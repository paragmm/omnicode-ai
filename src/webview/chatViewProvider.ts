import * as crypto from 'crypto';
import * as vscode from 'vscode';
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
import { getWorkspaceContextForPrompt } from '../context/workspaceContext';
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

export class ChatViewProvider
  implements vscode.WebviewViewProvider, ChatPromptTarget {
  public static readonly viewType = 'omnicode.chatView';

  private view?: vscode.WebviewView;
  private history: ChatMessage[] = [];
  private markedSections: MarkedSection[] = [];
  private activeAbortController?: AbortController;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly settings: SettingsManager,
    private readonly router: ProviderRouter,
    private readonly codeGenerator: CodeGenerator,
    private readonly rag: ProjectRagPipeline
  ) { }

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;

    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.extensionUri, 'src', 'webview', 'media'),
      ],
    };

    webviewView.webview.html = this.getHtmlForWebview(webviewView.webview);

    webviewView.webview.onDidReceiveMessage(async (msg) => {
      switch (msg.type) {
        case 'ready':
          await this.syncState();
          this.syncContext();
          this.syncMarkedSections();
          break;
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
        label: `${s.relativePath}:${s.startLine}-${s.endLine}`,
      })),
    });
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
    customSystemPrompt?: string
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
        const { files } = await this.rag.indexWorkspace();
        if (files > 0) {
          this.postActionLog('Read', `${files} workspace files`, 'RAG indexed');
        }
      }

      const ragChunks = this.rag.retrieve(prompt, 4);
      if (ragChunks.length > 0) {
        const seenFiles = new Set<string>();
        for (const chunk of ragChunks) {
          if (!seenFiles.has(chunk.relativePath)) {
            seenFiles.add(chunk.relativePath);
            this.postActionLog(
              'Read',
              chunk.relativePath,
              `RAG lines ${chunk.startLine}-${chunk.endLine}`
            );
          }
        }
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

    const systemContent =
      customSystemPrompt ??
    [
      'You are OmniCode AI, a coding assistant inside VS Code.',
      'When asked to create or generate a new file, output a heading with the relative file path like `### path/to/file.ext` followed by a fenced code block containing the complete file contents.',
      'When asked to update, modify, or add a section to an existing file (such as the active file), you MUST preserve all existing code, layout, and styles—only modify or insert the requested part, and output the updated file under `### path/to/file.ext` followed by a fenced code block.',
    ].join(' ');

    const enrichedUserMessage =
      contextSections.length > 0 && !customSystemPrompt
        ? `${prompt}\n\n---\nActive Editor Context:\n${contextSections.join('\n\n')}`
        : prompt;

    this.history.push({ role: 'user', content: enrichedUserMessage });

    const messages: ChatMessage[] = [
      { role: 'system', content: systemContent },
      ...this.history.slice(-10),
    ];

    await this.router.streamChat(
      messages,
      {
        onToken: (token) => {
          void this.view?.webview.postMessage({ type: 'streamToken', token });
        },
        onComplete: (fullText) => {
          if (fullText) {
            this.history.push({ role: 'assistant', content: fullText });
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
    isError = false
  ): void {
    void this.view?.webview.postMessage({
      type: 'actionLog',
      verb,
      file,
      detail,
      isError,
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
  <div class="toolbar">
    <select id="providerSelect" title="AI Provider">
      <option value="ollama">Ollama (Local)</option>
      <option value="openai">OpenAI</option>
      <option value="anthropic">Anthropic</option>
      <option value="gemini">Gemini</option>
      <option value="openrouter">OpenRouter</option>
    </select>
    <select id="modelSelect" title="Model"></select>
    <button id="refreshModelsBtn" title="Refresh Models">↻</button>
    <button id="stopBtn" class="danger" disabled title="Stop Generation">Stop</button>
    <button id="clearBtn" title="Clear Chat">Clear</button>
  </div>

  <div id="messages" class="messages">
    <div class="empty-state">
      Ask OmniCode AI to generate code, debug errors, or explain your current file. Active file context and diagnostics are attached automatically.
    </div>
  </div>

  <div class="composer">
    <div id="contextChips" class="context-chips"></div>
    <div class="input-row">
      <div class="input-box">
        <div id="markedChips" class="marked-chips"></div>
        <textarea id="promptInput" placeholder="Ask OmniCode AI... (Enter to send, Shift+Enter for newline)"></textarea>
      </div>
      <button id="sendBtn" class="send-btn">Send</button>
    </div>
  </div>

  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}
