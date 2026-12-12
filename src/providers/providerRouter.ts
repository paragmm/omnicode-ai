import * as vscode from 'vscode';
import { CloudProviderId, ProviderId, SettingsManager } from '../config/settingsManager';
import {
  ChatMessage,
  LLMProvider,
  StreamCallbacks,
  ToolDefinition,
} from './baseProvider';
import {
  AnthropicProvider,
  GeminiProvider,
  MissingApiKeyError,
  OpenAICompatibleProvider,
} from './cloudProvider';
import { OllamaOfflineError, OllamaProvider } from './ollamaProvider';

export class ProviderRouter {
  private readonly providers: Record<ProviderId, LLMProvider>;

  constructor(private readonly settings: SettingsManager) {
    this.providers = {
      ollama: new OllamaProvider(() => this.settings.getOllamaBaseUrl()),
      openai: new OpenAICompatibleProvider(
        'openai',
        () => this.settings.getApiKey('openai'),
        () => this.settings.getOpenAiBaseUrl()
      ),
      openrouter: new OpenAICompatibleProvider(
        'openrouter',
        () => this.settings.getApiKey('openrouter'),
        () => 'https://openrouter.ai/api/v1'
      ),
      anthropic: new AnthropicProvider(() => this.settings.getApiKey('anthropic')),
      gemini: new GeminiProvider(() => this.settings.getApiKey('gemini')),
    };
  }

  getProvider(providerId?: ProviderId): LLMProvider {
    const id = providerId ?? this.settings.getActiveProvider();
    return this.providers[id];
  }

  async listModels(providerId?: ProviderId): Promise<string[]> {
    const id = providerId ?? this.settings.getActiveProvider();
    try {
      return await this.providers[id].listModels();
    } catch (err) {
      if (err instanceof OllamaOfflineError) {
        void this.notifyOllamaOffline();
        return [];
      }
      throw err;
    }
  }

  async streamChat(
    messages: ChatMessage[],
    callbacks: StreamCallbacks,
    options?: {
      providerId?: ProviderId;
      model?: string;
      signal?: AbortSignal;
      tools?: ToolDefinition[];
    }
  ): Promise<void> {
    const providerId = options?.providerId ?? this.settings.getActiveProvider();
    const model = options?.model ?? this.settings.getDefaultModel();
    const provider = this.providers[providerId];

    await provider.streamChat(
      messages,
      model,
      {
        onToken: callbacks.onToken,
        onToolCalls: callbacks.onToolCalls,
        onComplete: callbacks.onComplete,
        onError: (err) => {
          if (err instanceof OllamaOfflineError) {
            void this.notifyOllamaOffline();
          } else if (err instanceof MissingApiKeyError) {
            void this.promptMissingKey(err.providerId as CloudProviderId);
          }
          callbacks.onError(err);
        },
      },
      options?.signal,
      options?.tools
    );
  }

  async notifyOllamaOffline(): Promise<void> {
    const choice = await vscode.window.showWarningMessage(
      `OmniCode AI: Ollama is not reachable at ${this.settings.getOllamaBaseUrl()}.`,
      'Install / Open Ollama',
      'Switch Provider'
    );

    if (choice === 'Install / Open Ollama') {
      void vscode.env.openExternal(vscode.Uri.parse('https://ollama.com/download'));
    } else if (choice === 'Switch Provider') {
      await vscode.commands.executeCommand('omnicode.selectModel');
    }
  }

  private async promptMissingKey(providerId: CloudProviderId): Promise<void> {
    const choice = await vscode.window.showWarningMessage(
      `OmniCode AI: No API key configured for ${providerId}.`,
      'Configure API Key'
    );
    if (choice === 'Configure API Key') {
      await this.settings.promptAndStoreApiKey(providerId);
    }
  }
}
