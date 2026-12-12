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

  async manageApiKeysAndEndpoints(): Promise<void> {
    const cloudProviders: Array<{ id: CloudProviderId; label: string }> = [
      { id: 'openai', label: 'OpenAI API Key' },
      { id: 'anthropic', label: 'Anthropic API Key' },
      { id: 'gemini', label: 'Google Gemini API Key' },
      { id: 'openrouter', label: 'OpenRouter API Key' },
    ];

    const items: Array<vscode.QuickPickItem & { actionId: string }> = [];
    for (const p of cloudProviders) {
      const existing = await this.getApiKey(p.id);
      items.push({
        label: p.label,
        description: existing ? 'Configured ✓ (click to update or remove)' : 'Not set',
        actionId: `key:${p.id}`,
      });
    }

    items.push(
      {
        label: 'Ollama Base URL',
        description: this.getOllamaBaseUrl(),
        actionId: 'url:ollama',
      },
      {
        label: 'OpenAI-Compatible Base URL',
        description: this.getOpenAiBaseUrl(),
        actionId: 'url:openai',
      }
    );

    const pick = await vscode.window.showQuickPick(items, {
      title: 'OmniCode AI: Manage API Keys & Endpoints',
      placeHolder: 'Select an API key or endpoint URL to add/modify',
    });

    if (!pick) {
      return;
    }

    if (pick.actionId.startsWith('key:')) {
      const provider = pick.actionId.slice(4) as CloudProviderId;
      const existing = await this.getApiKey(provider);
      if (existing) {
        const op = await vscode.window.showQuickPick(
          ['Update API Key', 'Remove API Key'],
          { placeHolder: `Modify ${pick.label}` }
        );
        if (op === 'Remove API Key') {
          await this.deleteApiKey(provider);
          vscode.window.showInformationMessage(
            `OmniCode AI: ${pick.label} removed.`
          );
          return;
        }
        if (!op) {
          return;
        }
      }
      await this.promptAndStoreApiKey(provider);
    } else if (pick.actionId === 'url:ollama') {
      const url = await vscode.window.showInputBox({
        title: 'Ollama Base URL',
        value: this.getOllamaBaseUrl(),
        prompt: 'Enter local or remote Ollama server URL',
        ignoreFocusOut: true,
      });
      if (url?.trim()) {
        await this.getConfig().update(
          'ollamaBaseUrl',
          url.trim(),
          vscode.ConfigurationTarget.Global
        );
        vscode.window.showInformationMessage('OmniCode AI: Ollama Base URL updated.');
      }
    } else if (pick.actionId === 'url:openai') {
      const url = await vscode.window.showInputBox({
        title: 'OpenAI-Compatible Base URL',
        value: this.getOpenAiBaseUrl(),
        prompt: 'Enter OpenAI, Groq, Together, or LM Studio /v1 URL',
        ignoreFocusOut: true,
      });
      if (url?.trim()) {
        await this.getConfig().update(
          'openaiBaseUrl',
          url.trim(),
          vscode.ConfigurationTarget.Global
        );
        vscode.window.showInformationMessage('OmniCode AI: OpenAI Base URL updated.');
      }
    }
  }
}
