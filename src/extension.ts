import * as vscode from 'vscode';
import {
  CloudProviderId,
  ProviderId,
  SettingsManager,
} from './config/settingsManager';
import {
  CodeGenerator,
  DIFF_SCHEME,
  DiffContentProvider,
} from './features/codeGenerator';
import {
  DebuggerAssistant,
  OmniCodeActionProvider,
} from './features/debuggerAssistant';
import { TestGenerator } from './features/testGenerator';
import { ProjectRagPipeline } from './context/ragPipeline';
import { ProviderRouter } from './providers/providerRouter';
import { ChatViewProvider } from './webview/chatViewProvider';

export function activate(context: vscode.ExtensionContext): void {
  const settings = new SettingsManager(context);
  const router = new ProviderRouter(settings);
  const rag = new ProjectRagPipeline();
  void rag.indexWorkspace();
  const diffProvider = new DiffContentProvider();
  const codeGenerator = new CodeGenerator(router, diffProvider);
  const chatProvider = new ChatViewProvider(
    context.extensionUri,
    settings,
    router,
    codeGenerator,
    rag
  );
  const debuggerAssistant = new DebuggerAssistant(chatProvider);
  const testGenerator = new TestGenerator(router);

  context.subscriptions.push(
    diffProvider,
    vscode.workspace.registerTextDocumentContentProvider(
      DIFF_SCHEME,
      diffProvider
    ),
    vscode.window.registerWebviewViewProvider(
      ChatViewProvider.viewType,
      chatProvider,
      { webviewOptions: { retainContextWhenHidden: true } }
    ),
    vscode.languages.registerCodeActionsProvider(
      { scheme: 'file' },
      new OmniCodeActionProvider(),
      { providedCodeActionKinds: OmniCodeActionProvider.providedCodeActionKinds }
    ),
    vscode.window.onDidChangeActiveTextEditor(() => chatProvider.syncContext()),
    vscode.languages.onDidChangeDiagnostics(() => chatProvider.syncContext()),
    vscode.workspace.onDidSaveTextDocument(() => {
      void rag.indexWorkspace();
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('omnicode.openChat', async () => {
      await vscode.commands.executeCommand('omnicode.chatView.focus');
    }),
    vscode.commands.registerCommand('omnicode.addSelectionToChat', async () => {
      await chatProvider.addSelectionToChat();
    }),
    vscode.commands.registerCommand('omnicode.generateCode', async () => {
      await codeGenerator.generateCode();
    }),
    vscode.commands.registerCommand(
      'omnicode.debugSelection',
      async (
        uri?: vscode.Uri,
        diagnostics?: readonly vscode.Diagnostic[]
      ) => {
        await debuggerAssistant.debugSelection(uri, diagnostics);
      }
    ),
    vscode.commands.registerCommand('omnicode.generateTests', async () => {
      await testGenerator.generateTests();
    }),
    vscode.commands.registerCommand('omnicode.acceptDiff', async (uri?: vscode.Uri) => {
      await codeGenerator.acceptDiff(uri);
    }),
    vscode.commands.registerCommand('omnicode.rejectDiff', async (uri?: vscode.Uri) => {
      await codeGenerator.rejectDiff(uri);
    }),
    vscode.commands.registerCommand('omnicode.selectModel', async () => {
      const providerChoice = await vscode.window.showQuickPick(
        [
          { label: 'Ollama (Local)', value: 'ollama' as ProviderId },
          { label: 'OpenAI', value: 'openai' as ProviderId },
          { label: 'Anthropic', value: 'anthropic' as ProviderId },
          { label: 'Google Gemini', value: 'gemini' as ProviderId },
          { label: 'OpenRouter', value: 'openrouter' as ProviderId },
        ],
        { placeHolder: 'Select AI Provider' }
      );
      if (!providerChoice) {
        return;
      }
      await settings.setActiveProvider(providerChoice.value);

      if (providerChoice.value !== 'ollama') {
        const existingKey = await settings.getApiKey(providerChoice.value);
        if (!existingKey) {
          await settings.promptAndStoreApiKey(providerChoice.value);
        }
      }

      const models = await router.listModels(providerChoice.value);
      if (models.length > 0) {
        const modelChoice = await vscode.window.showQuickPick(models, {
          placeHolder: `Select ${providerChoice.label} model`,
        });
        if (modelChoice) {
          await settings.setDefaultModel(modelChoice);
        }
      }
      await chatProvider.syncState();
    }),
    vscode.commands.registerCommand('omnicode.configureApiKey', async () => {
      const providerChoice = await vscode.window.showQuickPick(
        [
          { label: 'OpenAI', value: 'openai' as CloudProviderId },
          { label: 'Anthropic', value: 'anthropic' as CloudProviderId },
          { label: 'Google Gemini', value: 'gemini' as CloudProviderId },
          { label: 'OpenRouter', value: 'openrouter' as CloudProviderId },
        ],
        { placeHolder: 'Select provider to configure API key' }
      );
      if (!providerChoice) {
        return;
      }
      await settings.promptAndStoreApiKey(providerChoice.value);
    })
  );
}

export function deactivate(): void {}
