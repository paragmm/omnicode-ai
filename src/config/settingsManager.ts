import * as vscode from 'vscode';

export type ProviderId = 'ollama' | 'openai' | 'anthropic' | 'gemini' | 'openrouter';
export type CloudProviderId = Exclude<ProviderId, 'ollama'>;

const SECRET_KEY_PREFIX = 'omnicode.apiKey.';

export class SettingsManager {
  constructor(private readonly context: vscode.ExtensionContext) {}

  private getConfig(): vscode.WorkspaceConfiguration {
    return vscode.workspace.getConfiguration('omnicode');
  }

  getActiveProvider(): ProviderId {
    const value = this.getConfig().get<string>('defaultProvider', 'ollama');
    if (
      value === 'ollama' ||
      value === 'openai' ||
      value === 'anthropic' ||
      value === 'gemini' ||
      value === 'openrouter'
    ) {
      return value;
    }
    return 'ollama';
  }

  async setActiveProvider(provider: ProviderId): Promise<void> {
    await this.getConfig().update(
      'defaultProvider',
      provider,
      vscode.ConfigurationTarget.Global
    );
  }

  getOllamaBaseUrl(): string {
    return this.getConfig()
      .get<string>('ollamaBaseUrl', 'http://localhost:11434')
      .replace(/\/+$/, '');
  }

  getOpenAiBaseUrl(): string {
    return this.getConfig()
      .get<string>('openaiBaseUrl', 'https://api.openai.com/v1')
      .replace(/\/+$/, '');
  }

  getDefaultModel(): string {
    return this.getConfig().get<string>('defaultModel', 'qwen2.5-coder:7b');
  }

  async setDefaultModel(model: string): Promise<void> {
    await this.getConfig().update(
      'defaultModel',
      model,
      vscode.ConfigurationTarget.Global
    );
  }

  async getApiKey(provider: CloudProviderId): Promise<string | undefined> {
    return this.context.secrets.get(`${SECRET_KEY_PREFIX}${provider}`);
  }

  async setApiKey(provider: CloudProviderId, apiKey: string): Promise<void> {
    await this.context.secrets.store(`${SECRET_KEY_PREFIX}${provider}`, apiKey.trim());
  }

  async deleteApiKey(provider: CloudProviderId): Promise<void> {
    await this.context.secrets.delete(`${SECRET_KEY_PREFIX}${provider}`);
  }

  async promptAndStoreApiKey(provider: CloudProviderId): Promise<string | undefined> {
    const labels: Record<CloudProviderId, string> = {
      openai: 'OpenAI',
      anthropic: 'Anthropic',
      gemini: 'Google Gemini',
      openrouter: 'OpenRouter',
    };

    const entered = await vscode.window.showInputBox({
      title: `Configure ${labels[provider]} API Key`,
      prompt: `Enter your ${labels[provider]} API key (stored securely in VS Code SecretStorage)`,
      password: true,
      ignoreFocusOut: true,
      validateInput: (val) => (val.trim().length === 0 ? 'API key cannot be empty' : null),
    });

    if (!entered) {
      return undefined;
    }

    await this.setApiKey(provider, entered);
    vscode.window.showInformationMessage(
      `OmniCode AI: ${labels[provider]} API key saved securely.`
    );
    return entered.trim();
  }
}
