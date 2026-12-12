import * as vscode from 'vscode';
import { AgentLoop } from './agent/agentLoop';
import { ApprovalGate } from './agent/approvalGate';
import { SubagentManager } from './agent/subagentManager';
import { ToolRegistry } from './agent/toolRegistry';
import { EditFileTool } from './agent/tools/editFileTool';
import { ReadFileTool } from './agent/tools/readFileTool';
import { RunCommandTool } from './agent/tools/runCommandTool';
import { ListDirTool, SearchFilesTool } from './agent/tools/searchWorkspaceTool';
import { DelegateSubagentTool } from './agent/tools/subagentTool';
import { FetchUrlTool, WebSearchTool } from './agent/tools/webSearchTool';
import { WriteArtifactTool, UpdateStepsTool } from './agent/tools/artifactTools';
import {
  FindDefinitionTool,
  FindReferencesTool,
  GetFileSymbolsTool,
} from './agent/tools/symbolTools';
import { WriteFileTool } from './agent/tools/writeFileTool';
import { ProviderId, SettingsManager } from './config/settingsManager';
import { Embedder } from './context/embedder';
import { ProjectRagPipeline } from './context/ragPipeline';
import { TypedEventBus } from './core/eventBus';
import { ExtensionLogger } from './core/logger';
import {
  CodeGenerator,
  DIFF_SCHEME,
  DiffContentProvider,
} from './features/codeGenerator';
import { ChangeStagingManager } from './features/changeStagingManager';
import {
  DebuggerAssistant,
  OmniCodeActionProvider,
} from './features/debuggerAssistant';
import { InlineDiffDecorator } from './features/inlineDiffDecorator';
import { InlineEditController } from './features/inlineEditController';
import { TestGenerator } from './features/testGenerator';
import { McpManager } from './mcp/mcpManager';
import { McpToolAdapter } from './mcp/mcpToolAdapter';
import { ProviderRouter } from './providers/providerRouter';
import { ChatViewProvider } from './webview/chatViewProvider';

export function activate(context: vscode.ExtensionContext): void {
  const logger = new ExtensionLogger('OmniCode AI');
  const eventBus = new TypedEventBus();
  const approvalGate = new ApprovalGate(eventBus);
  const toolRegistry = new ToolRegistry();
  toolRegistry.register(new ReadFileTool());
  toolRegistry.register(new WriteFileTool());
  toolRegistry.register(new EditFileTool());
  toolRegistry.register(new ListDirTool());
  toolRegistry.register(new SearchFilesTool());
  toolRegistry.register(new RunCommandTool());
  toolRegistry.register(new WebSearchTool());
  toolRegistry.register(new FetchUrlTool());
  toolRegistry.register(new UpdateStepsTool());
  toolRegistry.register(new WriteArtifactTool());
  toolRegistry.register(new GetFileSymbolsTool());
  toolRegistry.register(new FindDefinitionTool());
  toolRegistry.register(new FindReferencesTool());

  const agentLoop = new AgentLoop(toolRegistry, eventBus, approvalGate);
  const settings = new SettingsManager(context);
  const router = new ProviderRouter(settings);
  const subagentManager = new SubagentManager(agentLoop, eventBus);
  toolRegistry.register(
    new DelegateSubagentTool(subagentManager, () => ({
      provider: router.getProvider(),
      model: settings.getDefaultModel(),
    }))
  );

  const mcpManager = new McpManager();
  const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (workspaceRoot) {
    void mcpManager
      .connectAll(workspaceRoot)
      .then((remoteTools) => {
        for (const rt of remoteTools) {
          toolRegistry.register(new McpToolAdapter(rt, mcpManager));
        }
        eventBus.emitMcpStatus(mcpManager.stats);
      })
      .catch((err) => logger.error('MCP connection failed', err));
  }
  const embedder = new Embedder({
    getOllamaBaseUrl: () => settings.getOllamaBaseUrl(),
  });
  const rag = new ProjectRagPipeline(embedder);
  void rag.indexWorkspace();
  const diffProvider = new DiffContentProvider();
  const codeGenerator = new CodeGenerator(router, diffProvider);
  const inlineDiffDecorator = new InlineDiffDecorator();
  const inlineEditController = new InlineEditController(
    router,
    inlineDiffDecorator
  );
  const stagingManager = new ChangeStagingManager(eventBus);
  const chatProvider = new ChatViewProvider(
    context.extensionUri,
    settings,
    router,
    codeGenerator,
    rag,
    context.workspaceState,
    eventBus,
    approvalGate,
    agentLoop,
    logger,
    stagingManager
  );
  const debuggerAssistant = new DebuggerAssistant(chatProvider);
  const testGenerator = new TestGenerator(router);

  context.subscriptions.push(
    logger,
    eventBus,
    mcpManager,
    diffProvider,
    inlineDiffDecorator,
    vscode.languages.registerCodeLensProvider(
      { scheme: 'file' },
      inlineDiffDecorator
    ),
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
    vscode.commands.registerCommand(
      'omnicode.addResourceToChat',
      async (uri?: vscode.Uri, selectedUris?: vscode.Uri[]) => {
        const targets =
          selectedUris && selectedUris.length > 0
            ? selectedUris
            : uri
            ? [uri]
            : [];
        await chatProvider.addResourcesToChat(targets);
      }
    ),
    vscode.commands.registerCommand('omnicode.generateCode', async () => {
      await codeGenerator.generateCode();
    }),
    vscode.commands.registerCommand('omnicode.inlineEdit', async () => {
      await inlineEditController.runInlineEdit();
    }),
    vscode.commands.registerCommand('omnicode.acceptInlineEdit', () => {
      inlineEditController.acceptInlineEdit();
    }),
    vscode.commands.registerCommand('omnicode.rejectInlineEdit', async () => {
      await inlineEditController.rejectInlineEdit();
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
      await settings.manageApiKeysAndEndpoints();
    }),
    vscode.commands.registerCommand('omnicode.viewRagIndex', async () => {
      if (rag.stats.files === 0) {
        await rag.indexWorkspace();
      }
      const doc = await vscode.workspace.openTextDocument({
        content: rag.getIndexReport(),
        language: 'markdown',
      });
      await vscode.window.showTextDocument(doc, { preview: true });
    })
  );
}

export function deactivate(): void {}
