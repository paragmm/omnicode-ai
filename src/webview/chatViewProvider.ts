import * as crypto from 'crypto';
import * as vscode from 'vscode';
import { AgentLoop, AgentMode } from '../agent/agentLoop';
import { ApprovalGate } from '../agent/approvalGate';
import { ArtifactManager } from '../artifacts/artifactManager';
import { ProviderId, SettingsManager } from '../config/settingsManager';
import {
  formatDiagnosticsForPrompt,
  getDocumentDiagnostics,
} from '../context/diagnosticsReader';
import {
  formatEditorContextForPrompt,
  getEditorContext,
} from '../context/editorContext';
import { ProjectRagPipeline } from '../context/ragPipeline';
import { SkillsManager } from '../context/skillsManager';
import { getWorkspaceFileTree, getWorkspaceContextForPrompt } from '../context/workspaceContext';
import { TypedEventBus } from '../core/eventBus';
import { ExtensionLogger } from '../core/logger';
import { ChangeStagingManager } from '../features/changeStagingManager';
import { CodeGenerator } from '../features/codeGenerator';
import { ChatPromptTarget } from '../features/debuggerAssistant';
import { ChatMessage } from '../providers/baseProvider';
import { ProviderRouter } from '../providers/providerRouter';

export interface MarkedSection {
  id: string;
  relativePath: string;
  startLine: number;
  endLine: number;
  languageId: string;
  code: string;
}

export interface ChatSession {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
}

export class ChatViewProvider
  implements vscode.WebviewViewProvider, ChatPromptTarget {
  public static readonly viewType = 'omnicode.chatView';

  private static readonly SESSIONS_KEY = 'omnicode.chatSessions';
  private static readonly ACTIVE_SESSION_KEY = 'omnicode.activeSessionId';

  private view?: vscode.WebviewView;
  private sessions: ChatSession[] = [];
  private activeSessionId: string;
  private history: ChatMessage[] = [];
  private markedSections: MarkedSection[] = [];
  private activeMode: AgentMode = 'fast';
  private activeAbortController?: AbortController;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly settings: SettingsManager,
    private readonly router: ProviderRouter,
    private readonly codeGenerator: CodeGenerator,
    private readonly rag: ProjectRagPipeline,
    private readonly workspaceState: vscode.Memento,
    private readonly eventBus: TypedEventBus,
    private readonly approvalGate: ApprovalGate,
    private readonly agentLoop: AgentLoop,
    private readonly logger: ExtensionLogger,
    private readonly stagingManager: ChangeStagingManager
  ) {
    this.sessions = this.workspaceState.get<ChatSession[]>(
      ChatViewProvider.SESSIONS_KEY,
      []
    );
    const savedActive = this.workspaceState.get<string>(
      ChatViewProvider.ACTIVE_SESSION_KEY
    );
    if (savedActive && this.sessions.some((s) => s.id === savedActive)) {
      this.activeSessionId = savedActive;
      this.history =
        this.sessions.find((s) => s.id === savedActive)?.messages ?? [];
    } else if (this.sessions.length > 0) {
      this.activeSessionId = this.sessions[0].id;
      this.history = this.sessions[0].messages;
    } else {
      const initial = this.createEmptySession();
      this.sessions.push(initial);
      this.activeSessionId = initial.id;
    }
  }

  private createEmptySession(): ChatSession {
    return {
      id: `session-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: 'New Chat',
      updatedAt: Date.now(),
      messages: [],
    };
  }

  private persistSessions(): void {
    const active = this.sessions.find((s) => s.id === this.activeSessionId);
    if (active) {
      active.messages = this.history.slice(-30);
      active.updatedAt = Date.now();
    }
    void this.workspaceState.update(
      ChatViewProvider.SESSIONS_KEY,
      this.sessions.slice(0, 20)
    );
    void this.workspaceState.update(
      ChatViewProvider.ACTIVE_SESSION_KEY,
      this.activeSessionId
    );
  }

  private syncSessions(): void {
    void this.view?.webview.postMessage({
      type: 'sessions',
      activeSessionId: this.activeSessionId,
      sessions: this.sessions.map((s) => ({
        id: s.id,
        title: s.title,
        updatedAt: s.updatedAt,
        count: s.messages.length,
      })),
    });
  }

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.extensionUri, 'src', 'webview', 'media'),
      ],
    };

    webviewView.webview.html = this.getHtmlForWebview(webviewView.webview);

    this.eventBus.onFocus((ev) => {
      void this.view?.webview.postMessage({ type: 'focusStatus', ...ev });
    });
    this.eventBus.onToolStart((ev) => {
      void this.view?.webview.postMessage({ type: 'toolStart', ...ev });
    });
    this.eventBus.onToolEnd((ev) => {
      void this.view?.webview.postMessage({ type: 'toolEnd', ...ev });
    });
    this.eventBus.onActionLog((ev) => {
      void this.view?.webview.postMessage({ type: 'actionLog', ...ev });
    });
    this.eventBus.onApprovalRequest((ev) => {
      void this.view?.webview.postMessage({ type: 'approvalRequest', ...ev });
    });
    this.eventBus.onSteps((ev) => {
      void this.view?.webview.postMessage({ type: 'stepsUpdate', ...ev });
    });
    this.eventBus.onArtifact((ev) => {
      void this.view?.webview.postMessage({ type: 'artifactCard', ...ev });
    });
    this.eventBus.onStagingUpdate((ev) => {
      void this.view?.webview.postMessage({ type: 'stagingUpdate', ...ev });
    });
    this.eventBus.onTerminalOutput((ev) => {
      void this.view?.webview.postMessage({ type: 'terminalOutput', ...ev });
    });
    this.eventBus.onSubagentStatus((ev) => {
      void this.view?.webview.postMessage({ type: 'subagentStatus', ...ev });
    });
    this.eventBus.onMcpStatus((ev) => {
      void this.view?.webview.postMessage({ type: 'mcpStatus', ...ev });
    });

    webviewView.webview.onDidReceiveMessage(async (msg) => {
      switch (msg.type) {
        case 'ready':
          await this.syncState();
          this.syncContext();
          this.syncMarkedSections();
          this.syncSessions();
          void this.view?.webview.postMessage({
            type: 'loadSessionMessages',
            messages: this.history,
          });
          void getWorkspaceFileTree().then((files) => {
            void this.view?.webview.postMessage({
              type: 'workspaceFilesList',
              files,
            });
          });
          break;
        case 'newSession': {
          const next = this.createEmptySession();
          this.sessions.unshift(next);
          this.activeSessionId = next.id;
          this.history = [];
          this.markedSections = [];
          this.persistSessions();
          this.syncSessions();
          this.syncMarkedSections();
          void this.view?.webview.postMessage({
            type: 'loadSessionMessages',
            messages: [],
          });
          break;
        }
        case 'switchSession': {
          const target = this.sessions.find((s) => s.id === msg.id);
          if (target) {
            this.activeSessionId = target.id;
            this.history = [...target.messages];
            this.persistSessions();
            this.syncSessions();
            void this.view?.webview.postMessage({
              type: 'loadSessionMessages',
              messages: this.history,
            });
          }
          break;
        }
        case 'deleteSession': {
          this.sessions = this.sessions.filter((s) => s.id !== msg.id);
          if (this.sessions.length === 0) {
            const fresh = this.createEmptySession();
            this.sessions.push(fresh);
            this.activeSessionId = fresh.id;
            this.history = [];
          } else if (this.activeSessionId === msg.id) {
            this.activeSessionId = this.sessions[0].id;
            this.history = [...this.sessions[0].messages];
          }
          this.persistSessions();
          this.syncSessions();
          void this.view?.webview.postMessage({
            type: 'loadSessionMessages',
            messages: this.history,
          });
          void getWorkspaceFileTree().then((files) => {
            void this.view?.webview.postMessage({
              type: 'workspaceFilesList',
              files,
            });
          });
          break;
        }
        case 'attachFiles': {
          const picked = await vscode.window.showOpenDialog({
            canSelectFiles: true,
            canSelectFolders: true,
            canSelectMany: true,
            openLabel: 'Attach to OmniCode Chat',
          });
          if (picked && picked.length > 0) {
            await this.handleDroppedResources(picked.map((u) => u.toString()));
          }
          break;
        }
        case 'manageApiKeys': {
          await this.settings.manageApiKeysAndEndpoints();
          await this.syncState();
          break;
        }
        case 'approvalResponse': {
          this.approvalGate.resolveApproval(
            msg.id as string,
            Boolean(msg.approved)
          );
          break;
        }
        case 'changeMode': {
          const m = msg.mode as AgentMode;
          if (m === 'planning' || m === 'fast' || m === 'ask') {
            this.activeMode = m;
          }
          break;
        }
        case 'openArtifact': {
          const filePath = msg.filePath as string;
          if (filePath) {
            const doc = await vscode.workspace.openTextDocument(
              vscode.Uri.file(filePath)
            );
            await vscode.window.showTextDocument(doc, { preview: false });
          }
          break;
        }
        case 'approvePlan': {
          await this.handleUserPrompt(
            'The implementation plan is approved. Proceed to execute it step by step and update the task checklist.',
            undefined,
            'fast'
          );
          break;
        }
        case 'acceptAllChanges': {
          this.stagingManager.acceptAll();
          break;
        }
        case 'rejectAllChanges': {
          const count = await this.stagingManager.rejectAll();
          vscode.window.showInformationMessage(
            `OmniCode AI: Reverted ${count} file(s).`
          );
          break;
        }
        case 'openChangedFile': {
          const fullPath = msg.fullPath as string;
          if (fullPath) {
            const doc = await vscode.workspace.openTextDocument(
              vscode.Uri.file(fullPath)
            );
            await vscode.window.showTextDocument(doc, { preview: true });
          }
          break;
        }
        case 'openWorkspaceFile': {
          const rel = (msg.file as string).split(':')[0];
          const root = vscode.workspace.workspaceFolders?.[0]?.uri;
          if (root && rel) {
            const doc = await vscode.workspace.openTextDocument(
              vscode.Uri.joinPath(root, rel)
            );
            await vscode.window.showTextDocument(doc, { preview: true });
          }
          break;
        }
        case 'listWorkspaceFiles': {
          const files = await getWorkspaceFileTree();
          void this.view?.webview.postMessage({
            type: 'workspaceFilesList',
            files,
          });
          break;
        }
        case 'attachRelativeFile': {
          const root = vscode.workspace.workspaceFolders?.[0]?.uri;
          const rel = String(msg.file ?? '').trim();
          if (root && rel) {
            await this.handleDroppedResources([
              vscode.Uri.joinPath(root, rel).toString(),
            ]);
          }
          break;
        }
        case 'changeProvider':
          await this.settings.setActiveProvider(msg.provider as ProviderId);
          await this.syncState();
          break;
        case 'changeModel':
          await this.settings.setDefaultModel(msg.model as string);
          break;
        case 'refreshModels':
          await this.syncState();
          break;
        case 'clearChat':
          this.history = [];
          this.markedSections = [];
          this.syncMarkedSections();
          break;
        case 'removeMarkedSection':
          this.markedSections = this.markedSections.filter(
            (s) => s.id !== msg.id
          );
          this.syncMarkedSections();
          break;
        case 'dropResources':
          await this.handleDroppedResources(msg.uris as string[]);
          break;
        case 'dropInlineFiles':
          this.handleDroppedInlineFiles(
            msg.files as Array<{ name: string; content: string }>
          );
          break;
        case 'stop':
          this.activeAbortController?.abort();
          break;
        case 'sendPrompt':
          await this.handleUserPrompt(msg.prompt as string);
          break;
        case 'copyCode':
          await vscode.env.clipboard.writeText(msg.code as string);
          vscode.window.showInformationMessage('OmniCode AI: Code copied.');
          break;
        case 'insertCode':
          await this.insertCodeAtCursor(msg.code as string);
          break;
        case 'applyDiff':
          await this.applyDiffInEditor(msg.code as string);
          break;
        case 'createFile':
          await this.createFileFromCodeBlock(
            msg.code as string,
            msg.lang as string
          );
          break;
      }
    });
  }

  async focusAndSendPrompt(
    prompt: string,
    systemPrompt?: string
  ): Promise<void> {
    await vscode.commands.executeCommand('omnicode.chatView.focus');
    await this.handleUserPrompt(prompt, systemPrompt);
  }

  async addResourcesToChat(uris: vscode.Uri[]): Promise<void> {
    if (uris.length === 0) {
      return;
    }
    await vscode.commands.executeCommand('omnicode.chatView.focus');
    await this.handleDroppedResources(uris.map((u) => u.toString()));
  }

  async addSelectionToChat(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showInformationMessage(
        'OmniCode AI: Open a file and select code to mark it.'
      );
      return;
    }

    const { document, selection } = editor;
    const startLine = selection.start.line + 1;
    const endLine = selection.end.line + 1;
    const code = selection.isEmpty
      ? document.lineAt(selection.active.line).text
      : document.getText(selection);

    if (!code.trim()) {
      return;
    }

    const relativePath = vscode.workspace.asRelativePath(document.uri, false);
    const id = `${relativePath}:${startLine}-${endLine}`;

    if (!this.markedSections.some((s) => s.id === id)) {
      this.markedSections.push({
        id,
        relativePath,
        startLine,
        endLine,
        languageId: document.languageId,
        code,
      });
    }

    await vscode.commands.executeCommand('omnicode.chatView.focus');
    this.syncMarkedSections();
    void this.view?.webview.postMessage({
      type: 'insertPromptRef',
      ref: `${relativePath}:${startLine}-${endLine}`,
    });
  }

  private syncMarkedSections(): void {
    void this.view?.webview.postMessage({
      type: 'markedSections',
      sections: this.markedSections.map((s) => ({
        id: s.id,
        label:
          s.startLine === 0 && s.endLine === 0
            ? s.relativePath
            : `${s.relativePath}:${s.startLine}-${s.endLine}`,
      })),
    });
  }

  private handleDroppedInlineFiles(
    files: Array<{ name: string; content: string }>
  ): void {
    const insertedRefs: string[] = [];
    for (const f of files) {
      if (!f.name) {
        continue;
      }
      const lines = f.content.split(/\r?\n/);
      const trimmed =
        f.content.length > 4000
          ? `${f.content.slice(0, 4000)}\n... [truncated]`
          : f.content;
      if (!this.markedSections.some((s) => s.id === f.name)) {
        this.markedSections.push({
          id: f.name,
          relativePath: f.name,
          startLine: 1,
          endLine: lines.length,
          languageId: '',
          code: trimmed,
        });
      }
      insertedRefs.push(`@${f.name}`);
      this.postActionLog('Read', f.name, `${lines.length} lines`);
    }
    this.syncMarkedSections();
    if (insertedRefs.length > 0) {
      void this.view?.webview.postMessage({
        type: 'insertPromptRef',
        ref: insertedRefs.join(' '),
      });
    } else {
      void this.view?.webview.postMessage({ type: 'focusInput' });
    }
  }

  private async handleDroppedResources(rawUris: string[]): Promise<void> {
    const insertedRefs: string[] = [];
    for (const raw of rawUris) {
      let uri: vscode.Uri;
      try {
        uri =
          raw.startsWith('file://') || raw.includes('://')
            ? vscode.Uri.parse(raw)
            : vscode.Uri.file(raw);
      } catch {
        continue;
      }

      try {
        const stat = await vscode.workspace.fs.stat(uri);
        const rel = vscode.workspace.asRelativePath(uri, false);

        if ((stat.type & vscode.FileType.Directory) !== 0) {
          const files = await vscode.workspace.findFiles(
            new vscode.RelativePattern(uri, '**/*'),
            '**/{node_modules,dist,out,.git}/**',
            30
          );
          const list = files
            .map((f) => vscode.workspace.asRelativePath(f, false))
            .sort()
            .join('\n');
          const id = `${rel}/`;
          if (!this.markedSections.some((s) => s.id === id)) {
            this.markedSections.push({
              id,
              relativePath: id,
              startLine: 0,
              endLine: 0,
              languageId: 'text',
              code: `Folder contents (${files.length} files):\n${list}`,
            });
          }
          this.postActionLog('Read', id, `${files.length} files`);
          insertedRefs.push(`@${id}`);
        } else {
          const bytes = await vscode.workspace.fs.readFile(uri);
          const rawText = Buffer.from(bytes).toString('utf8');
          const lines = rawText.split(/\r?\n/);
          const content =
            rawText.length > 4000
              ? `${rawText.slice(0, 4000)}\n... [truncated]`
              : rawText;
          if (!this.markedSections.some((s) => s.id === rel)) {
            this.markedSections.push({
              id: rel,
              relativePath: rel,
              startLine: 1,
              endLine: lines.length,
              languageId: '',
              code: content,
            });
          }
          this.postActionLog('Read', rel, `${lines.length} lines`);
          insertedRefs.push(`@${rel}`);
        }
      } catch {
        // Ignore inaccessible dropped items
      }
    }

    this.syncMarkedSections();
    if (insertedRefs.length > 0) {
      void this.view?.webview.postMessage({
        type: 'insertPromptRef',
        ref: insertedRefs.join(' '),
      });
    } else {
      void this.view?.webview.postMessage({ type: 'focusInput' });
    }
  }

  syncContext(): void {
    if (!this.view) {
      return;
    }
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void this.view.webview.postMessage({
        type: 'context',
        fileName: '',
        errorCount: 0,
      });
      return;
    }

    const fileName = vscode.workspace.asRelativePath(
      editor.document.uri,
      false
    );
    const diagnostics = getDocumentDiagnostics(editor.document.uri, false);

    void this.view.webview.postMessage({
      type: 'context',
      fileName,
      errorCount: diagnostics.length,
    });
  }

  async syncState(): Promise<void> {
    if (!this.view) {
      return;
    }
    const provider = this.settings.getActiveProvider();
    let models: string[] = [];
    try {
      models = await this.router.listModels(provider);
    } catch {
      models = [];
    }

    let currentModel = this.settings.getDefaultModel();
    if (models.length > 0 && !models.includes(currentModel)) {
      currentModel = models[0];
      await this.settings.setDefaultModel(currentModel);
    }

    await this.view.webview.postMessage({
      type: 'state',
      provider,
      model: currentModel,
      models,
    });
  }

  private async handleUserPrompt(
    prompt: string,
    customSystemPrompt?: string,
    modeOverride?: AgentMode
  ): Promise<void> {
    if (!this.view) {
      return;
    }

    this.activeAbortController?.abort();
    const controller = new AbortController();
    this.activeAbortController = controller;

    await this.view.webview.postMessage({ type: 'userMessage', text: prompt });
    await this.view.webview.postMessage({ type: 'streamStart' });

    const ctx = getEditorContext();
    const contextSections: string[] = [];
    if (ctx) {
      this.postActionLog('Read', ctx.relativePath, `line ${ctx.cursorLine}`);
      contextSections.push(formatEditorContextForPrompt(ctx));
      const diags = getDocumentDiagnostics(ctx.uri, false);
      if (diags.length > 0) {
        contextSections.push(formatDiagnosticsForPrompt(diags, ctx.relativePath));
      }
    }

    if (!customSystemPrompt) {
      if (this.rag.stats.files === 0) {
        // Index in background so large projects never block the chat response
        void this.rag.indexWorkspace();
      }

      const ragChunks = await this.rag.retrieveHybrid(prompt, 4);
      if (ragChunks.length > 0) {
        const seenFiles = Array.from(new Set(ragChunks.map((c) => c.relativePath)));
        this.postActionLog(
          'Read',
          seenFiles.slice(0, 2).join(', ') +
            (seenFiles.length > 2 ? ` +${seenFiles.length - 2} more` : ''),
          `RAG (${ragChunks.length} match${ragChunks.length === 1 ? '' : 'es'})`,
          false,
          ragChunks.map((c) => `${c.relativePath}:${c.startLine}-${c.endLine}`)
        );
        const ragText = ragChunks
          .map(
            (c) =>
              `Relevant Project Context (${c.relativePath}:${c.startLine}-${c.endLine}):\n\`\`\`\n${c.content}\n\`\`\``
          )
          .join('\n\n');
        contextSections.push(ragText);
      }

      if (this.markedSections.length > 0) {
        const markedText = this.markedSections
          .map(
            (s) =>
              `Marked Section (${s.relativePath} lines ${s.startLine}-${s.endLine}):\n\`\`\`${s.languageId}\n${s.code}\n\`\`\``
          )
          .join('\n\n');
        contextSections.unshift(markedText);
      }
      const workspaceCtx = await getWorkspaceContextForPrompt(prompt, ctx);
      if (workspaceCtx) {
        contextSections.push(workspaceCtx);
      }
    }

    const instructions = !customSystemPrompt
      ? await this.rag.loadProjectInstructions()
      : { files: [], combinedText: '' };

    const skillsManager = new SkillsManager();
    const matchedSkills = !customSystemPrompt
      ? await skillsManager.loadMatchingSkills(prompt)
      : [];
    if (matchedSkills.length > 0) {
      this.postActionLog(
        'Read',
        matchedSkills.map((s) => s.relativePath).join(', '),
        'Skills'
      );
    }
    const skillsText = matchedSkills
      .map((s) => `### Skill (${s.name}):\n${s.content}`)
      .join('\n\n');

    const effectiveMode = modeOverride ?? this.activeMode;
    const modeInstruction =
      effectiveMode === 'planning'
        ? 'MODE: PLANNING. Research the codebase using read-only tools, create `implementation_plan.md` using `write_artifact` and `update_steps`, then STOP and ask the user to click Proceed.'
        : effectiveMode === 'ask'
        ? 'MODE: ASK (Read-only). Answer questions using read-only tools without modifying files or running commands.'
        : 'MODE: FAST. Inspect, edit, and verify changes directly.';

    const systemContent =
      customSystemPrompt ??
      [
        'You are OmniCode AI, an autonomous coding agent inside VS Code.',
        modeInstruction,
        'You have tools to read files (`read_file`), list/search the workspace (`list_dir`, `search_files`), edit or create files (`edit_file`, `write_file`), search the internet (`web_search`, `fetch_url`), manage steps/artifacts (`update_steps`, `write_artifact`), look up LSP symbols (`get_file_symbols`, `find_definition`, `find_references`), and run terminal commands (`run_command`).',
        'If you output code blocks directly without using tools, use `### path/to/file.ext` followed by a fenced code block.',
        instructions.combinedText
          ? `\nFollow these project rules, instructions, and plans:\n${instructions.combinedText}`
          : '',
        skillsText ? `\nActive Skills:\n${skillsText}` : '',
      ]
        .filter(Boolean)
        .join(' ');

    const MAX_CONTEXT_CHARS = 8000;
    const rawContext = contextSections.join('\n\n');
    const boundedContext =
      rawContext.length > MAX_CONTEXT_CHARS
        ? `${rawContext.slice(0, MAX_CONTEXT_CHARS)}\n... [context truncated for speed]`
        : rawContext;

    const enrichedUserMessage =
      boundedContext.length > 0 && !customSystemPrompt
        ? `${prompt}\n\n---\nActive Editor Context:\n${boundedContext}`
        : prompt;

    this.history.push({ role: 'user', content: enrichedUserMessage });
    const activeSession = this.sessions.find(
      (s) => s.id === this.activeSessionId
    );
    if (activeSession && activeSession.title === 'New Chat') {
      activeSession.title =
        prompt.length > 36 ? `${prompt.slice(0, 36)}...` : prompt;
      this.syncSessions();
    }
    this.persistSessions();

    const messages: ChatMessage[] = [
      { role: 'system', content: systemContent },
      ...this.history.slice(-6),
    ];

    const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!customSystemPrompt && workspaceRoot) {
      try {
        const artifactManager = new ArtifactManager(workspaceRoot);
        const result = await this.agentLoop.run({
          provider: this.router.getProvider(),
          model: this.settings.getDefaultModel(),
          messages,
          workspaceRoot,
          mode: effectiveMode,
          sessionId: this.activeSessionId,
          artifactManager,
          stagingManager: this.stagingManager,
          signal: controller.signal,
          onToken: (token) => {
            void this.view?.webview.postMessage({ type: 'streamToken', token });
          },
        });
        if (result.finalText) {
          this.history.push({ role: 'assistant', content: result.finalText });
          this.persistSessions();
        }
        void this.view?.webview.postMessage({ type: 'streamEnd' });
        if (result.finalText && result.toolCallsExecuted === 0) {
          void this.extractAndCreateFiles(result.finalText);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.error('AgentLoop failed', err);
        void this.view?.webview.postMessage({
          type: 'streamError',
          error: msg,
        });
      }
      return;
    }

    await this.router.streamChat(
      messages,
      {
        onToken: (token) => {
          void this.view?.webview.postMessage({ type: 'streamToken', token });
        },
        onComplete: (fullText) => {
          if (fullText) {
            this.history.push({ role: 'assistant', content: fullText });
            this.persistSessions();
          }
          void this.view?.webview.postMessage({ type: 'streamEnd' });
          if (fullText && !customSystemPrompt) {
            void this.extractAndCreateFiles(fullText);
          }
        },
        onError: (err) => {
          void this.view?.webview.postMessage({
            type: 'streamError',
            error: err.message,
          });
        },
      },
      { signal: controller.signal }
    );
  }

  private async insertCodeAtCursor(code: string): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showInformationMessage(
        'OmniCode AI: Open an editor to insert code.'
      );
      return;
    }
    await editor.edit((editBuilder) => {
      editBuilder.replace(editor.selection, code);
    });
  }

  private async applyDiffInEditor(code: string): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      vscode.window.showInformationMessage(
        'OmniCode AI: Open an editor to preview diff.'
      );
      return;
    }
    await this.codeGenerator.openDiffPreview(editor, code);
  }

  private async createFileFromCodeBlock(
    code: string,
    lang?: string
  ): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) {
      vscode.window.showErrorMessage(
        'OmniCode AI: Open a workspace folder first to create files.'
      );
      return;
    }

    const extMap: Record<string, string> = {
      html: 'index.html',
      css: 'styles.css',
      javascript: 'index.js',
      js: 'index.js',
      typescript: 'index.ts',
      ts: 'index.ts',
      python: 'main.py',
      py: 'main.py',
      json: 'data.json',
    };
    const defaultName = extMap[(lang ?? '').toLowerCase()] ?? 'generated.txt';

    const fileName = await vscode.window.showInputBox({
      title: 'OmniCode AI: Create File',
      prompt: 'Enter relative file path to create in workspace',
      value: defaultName,
      ignoreFocusOut: true,
    });
    if (!fileName) {
      return;
    }

    await this.writeAndCheckFile(folder.uri, fileName.trim(), code);
  }

  private async extractAndCreateFiles(fullText: string): Promise<void> {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) {
      return;
    }

    const fileBlockRegex =
    /###\s*`?([a-zA-Z0-9_./-]+\.[a-zA-Z0-9]+)`?\s*[\r\n\s]+```[a-zA-Z0-9_-]*(?:\r?\n|\s+)([\s\S]*?)```/g;

    let match: RegExpExecArray | null;
    while ((match = fileBlockRegex.exec(fullText)) !== null) {
      const relativePath = match[1].trim();
      const content = match[2];
      await this.writeAndCheckFile(folder.uri, relativePath, content);
    }
  }

  private postActionLog(
    verb: 'Read' | 'Created' | 'Updated' | 'Checked',
    file: string,
    detail?: string,
    isError = false,
    items?: string[]
  ): void {
    void this.view?.webview.postMessage({
      type: 'actionLog',
      verb,
      file,
      detail,
      isError,
      items,
    });
  }

  private async writeAndCheckFile(
    workspaceRoot: vscode.Uri,
    relativePath: string,
    content: string
  ): Promise<void> {
    const targetUri = vscode.Uri.joinPath(workspaceRoot, relativePath);
    let existed = false;
    try {
      await vscode.workspace.fs.stat(targetUri);
      existed = true;
    } catch {
      existed = false;
    }

    if (existed) {
      const doc = await vscode.workspace.openTextDocument(targetUri);
      const editor = await vscode.window.showTextDocument(doc, { preview: false });
      this.postActionLog('Updated', relativePath, 'Reviewing diff');
      const fullRange = new vscode.Range(
        new vscode.Position(0, 0),
        doc.lineAt(Math.max(0, doc.lineCount - 1)).range.end
      );
      editor.selection = new vscode.Selection(fullRange.start, fullRange.end);
      await this.codeGenerator.openDiffPreview(editor, content.trimEnd() + '\n');
      return;
    }

    await vscode.workspace.fs.writeFile(
      targetUri,
      Buffer.from(content.trimEnd() + '\n', 'utf8')
    );

    this.postActionLog('Created', relativePath);

    const doc = await vscode.workspace.openTextDocument(targetUri);
    await vscode.window.showTextDocument(doc, { preview: false });

    // Brief pause to let language servers compute diagnostics on the new file
    await new Promise((resolve) => setTimeout(resolve, 600));
    const diags = getDocumentDiagnostics(targetUri, true);
    const errors = diags.filter((d) => d.severity === 'Error');
    const warnings = diags.filter((d) => d.severity === 'Warning');

    const detail = `${errors.length} error(s), ${warnings.length} warning(s)`;
    this.postActionLog('Checked', relativePath, detail, errors.length > 0);
  }

  private getHtmlForWebview(webview: vscode.Webview): string {
    const nonce = crypto.randomBytes(16).toString('hex');
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(
        this.extensionUri,
        'src',
        'webview',
        'media',
        'chat.css'
      )
    );
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(
        this.extensionUri,
        'src',
        'webview',
        'media',
        'chat.js'
      )
    );

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource}; script-src 'nonce-${nonce}';" />
  <link href="${styleUri}" rel="stylesheet" />
  <title>OmniCode AI</title>
</head>
<body>
  <header class="topbar">
    <div class="topbar-left">
      <button id="historyBtn" class="icon-btn" title="Chat Sessions">☰ <span id="activeSessionTitle">New Chat</span></button>
    </div>
    <div class="topbar-right">
      <span id="mcpBadge" class="mcp-badge hidden" title="Connected MCP Tools"></span>
      <button id="newSessionBtn" class="pill-btn" title="New Chat Session">+ New</button>
      <button id="clearBtn" class="icon-btn" title="Clear Current Chat">Clear</button>
    </div>
  </header>

  <div id="sessionsPanel" class="sessions-panel hidden">
    <div class="sessions-header">
      <span>Sessions</span>
      <button id="closeSessionsBtn" class="icon-btn" title="Close">×</button>
    </div>
    <div id="sessionsList" class="sessions-list"></div>
  </div>

  <div id="focusBanner" class="focus-banner hidden">
    <span class="pulse-dot"></span>
    <span id="focusText">Thinking...</span>
  </div>

  <details id="stepsPanel" class="steps-panel hidden">
    <summary id="stepsSummary">Task Progress</summary>
    <div id="stepsList" class="steps-list"></div>
  </details>

  <div id="messages" class="messages">
    <div class="empty-state">
      <strong>OmniCode AI</strong><br />
      Ask anything, press <code>Ctrl+L</code> to mark code, or drag &amp; drop / click <code>+</code> to attach files &amp; folders.
    </div>
  </div>

  <div id="stagingBar" class="staging-bar hidden"></div>

  <div class="composer">
    <div id="slashMenu" class="slash-menu hidden"></div>
    <div class="composer-card">
      <div id="contextChips" class="context-chips"></div>
      <div id="markedChips" class="marked-chips"></div>
      <div id="promptInput" class="prompt-editor" contenteditable="true" data-placeholder="Ask anything... (Enter to send, Shift+Enter for newline)"></div>
      <div class="composer-footer">
        <div class="composer-tools">
          <button id="attachBtn" class="tool-btn" title="Attach File or Folder (+)">+</button>
          <select id="modeSelect" title="Agent Mode">
            <option value="fast">Fast</option>
            <option value="planning">Planning</option>
            <option value="ask">Ask</option>
          </select>
          <select id="providerSelect" title="AI Provider">
            <option value="ollama">Ollama</option>
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic</option>
            <option value="gemini">Gemini</option>
            <option value="openrouter">OpenRouter</option>
          </select>
          <select id="modelSelect" title="Model"></select>
          <button id="refreshModelsBtn" class="tool-btn" title="Refresh Models">↻</button>
          <button id="apiKeysBtn" class="tool-btn" title="Add / Modify API Keys & Endpoints">⚙</button>
        </div>
        <div class="composer-actions">
          <button id="stopBtn" class="stop-btn hidden" title="Stop Generation">■ Stop</button>
          <button id="sendBtn" class="send-btn" title="Send">↑</button>
        </div>
      </div>
    </div>
  </div>

  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}
