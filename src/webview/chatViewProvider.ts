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
import { CodeGenerator } from '../features/codeGenerator';
import { ChatPromptTarget } from '../features/debuggerAssistant';
import { ChatMessage } from '../providers/baseProvider';
import { ProviderRouter } from '../providers/providerRouter';

export class ChatViewProvider
  implements vscode.WebviewViewProvider, ChatPromptTarget
{
  public static readonly viewType = 'omnicode.chatView';

  private view?: vscode.WebviewView;
  private history: ChatMessage[] = [];
  private activeAbortController?: AbortController;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly settings: SettingsManager,
    private readonly router: ProviderRouter,
    private readonly codeGenerator: CodeGenerator
  ) {}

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
      contextSections.push(formatEditorContextForPrompt(ctx));
      const diags = getDocumentDiagnostics(ctx.uri, false);
      if (diags.length > 0) {
        contextSections.push(formatDiagnosticsForPrompt(diags, ctx.relativePath));
      }
    }

    const systemContent =
      customSystemPrompt ??
      'You are OmniCode AI, a helpful coding assistant inside VS Code. Provide clear, accurate answers and wrap code snippets in fenced markdown code blocks.';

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
      <textarea id="promptInput" placeholder="Ask OmniCode AI... (Enter to send, Shift+Enter for newline)"></textarea>
      <button id="sendBtn" class="send-btn">Send</button>
    </div>
  </div>

  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }
}
