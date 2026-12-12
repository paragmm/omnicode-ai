import Anthropic from '@anthropic-ai/sdk';
import { GoogleGenerativeAI } from '@google/generative-ai';
import OpenAI from 'openai';
import { ChatMessage, LLMProvider, StreamCallbacks } from './baseProvider';

export type ApiKeyResolver = () => Promise<string | undefined>;

export class MissingApiKeyError extends Error {
  constructor(public readonly providerId: string) {
    super(`API key for "${providerId}" is not configured.`);
    this.name = 'MissingApiKeyError';
  }
}

export class OpenAICompatibleProvider implements LLMProvider {
  constructor(
    readonly id: 'openai' | 'openrouter',
    private readonly getApiKey: ApiKeyResolver,
    private readonly getBaseUrl: () => string
  ) {}

  async listModels(): Promise<string[]> {
    const apiKey = await this.getApiKey();
    const baseURL =
      this.id === 'openrouter'
        ? 'https://openrouter.ai/api/v1'
        : this.getBaseUrl();

    if (!apiKey && this.id !== 'openrouter') {
      return [];
    }

    try {
      const headers: Record<string, string> = {};
      if (apiKey) {
        headers['Authorization'] = `Bearer ${apiKey}`;
      }
      const res = await fetch(`${baseURL}/models`, { headers });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as { data?: Array<{ id?: string }> };
      const ids = (data.data ?? [])
        .map((m) => m.id ?? '')
        .filter((id) => id.length > 0);

      if (this.id === 'openai' && baseURL.includes('api.openai.com')) {
        const chatIds = ids.filter((id) =>
          /^(gpt-|o[134]-|o[134]$|chatgpt-)/.test(id)
        );
        return (chatIds.length > 0 ? chatIds : ids).sort();
      }
      return ids;
    } catch {
      return [];
    }
  }

  async streamChat(
    messages: ChatMessage[],
    model: string,
    callbacks: StreamCallbacks,
    signal?: AbortSignal
  ): Promise<void> {
    const apiKey = await this.getApiKey();
    if (!apiKey) {
      callbacks.onError(new MissingApiKeyError(this.id));
      return;
    }

    const baseURL =
      this.id === 'openrouter'
        ? 'https://openrouter.ai/api/v1'
        : this.getBaseUrl();

    const client = new OpenAI({
      apiKey,
      baseURL,
    });

    let fullText = '';
    try {
      const stream = await client.chat.completions.create(
        {
          model,
          messages: messages.map((m) => ({ role: m.role, content: m.content })),
          stream: true,
        },
        { signal }
      );

      for await (const chunk of stream) {
        if (signal?.aborted) {
          break;
        }
        const token = chunk.choices[0]?.delta?.content ?? '';
        if (token) {
          fullText += token;
          callbacks.onToken(token);
        }
      }
      callbacks.onComplete(fullText);
    } catch (err) {
      if (signal?.aborted) {
        callbacks.onComplete(fullText);
        return;
      }
      callbacks.onError(err instanceof Error ? err : new Error(String(err)));
    }
  }
}

export class AnthropicProvider implements LLMProvider {
  readonly id = 'anthropic';

  constructor(private readonly getApiKey: ApiKeyResolver) {}

  async listModels(): Promise<string[]> {
    const apiKey = await this.getApiKey();
    if (!apiKey) {
      return [];
    }

    try {
      const res = await fetch('https://api.anthropic.com/v1/models', {
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as { data?: Array<{ id?: string }> };
      return (data.data ?? [])
        .map((m) => m.id ?? '')
        .filter((id) => id.length > 0);
    } catch {
      return [];
    }
  }

  async streamChat(
    messages: ChatMessage[],
    model: string,
    callbacks: StreamCallbacks,
    signal?: AbortSignal
  ): Promise<void> {
    const apiKey = await this.getApiKey();
    if (!apiKey) {
      callbacks.onError(new MissingApiKeyError(this.id));
      return;
    }

    const client = new Anthropic({ apiKey });
    const systemPrompt = messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');

    const conversation = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
      }));

    let fullText = '';
    try {
      const stream = client.messages.stream(
        {
          model,
          max_tokens: 4096,
          system: systemPrompt || undefined,
          messages: conversation,
        },
        { signal }
      );

      for await (const event of stream) {
        if (signal?.aborted) {
          break;
        }
        if (
          event.type === 'content_block_delta' &&
          event.delta.type === 'text_delta'
        ) {
          const token = event.delta.text;
          fullText += token;
          callbacks.onToken(token);
        }
      }

      callbacks.onComplete(fullText);
    } catch (err) {
      if (signal?.aborted) {
        callbacks.onComplete(fullText);
        return;
      }
      callbacks.onError(err instanceof Error ? err : new Error(String(err)));
    }
  }
}

export class GeminiProvider implements LLMProvider {
  readonly id = 'gemini';

  constructor(private readonly getApiKey: ApiKeyResolver) {}

  async listModels(): Promise<string[]> {
    const apiKey = await this.getApiKey();
    if (!apiKey) {
      return [];
    }

    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(
          apiKey
        )}`
      );
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as {
        models?: Array<{
          name?: string;
          supportedGenerationMethods?: string[];
        }>;
      };
      return (data.models ?? [])
        .filter((m) =>
          m.supportedGenerationMethods?.includes('generateContent')
        )
        .map((m) => (m.name ?? '').replace(/^models\//, ''))
        .filter((id) => id.length > 0);
    } catch {
      return [];
    }
  }

  async streamChat(
    messages: ChatMessage[],
    model: string,
    callbacks: StreamCallbacks,
    signal?: AbortSignal
  ): Promise<void> {
    const apiKey = await this.getApiKey();
    if (!apiKey) {
      callbacks.onError(new MissingApiKeyError(this.id));
      return;
    }

    const genAI = new GoogleGenerativeAI(apiKey);
    const systemInstruction = messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');

    const nonSystem = messages.filter((m) => m.role !== 'system');
    const lastMessage = nonSystem[nonSystem.length - 1];
    const history = nonSystem.slice(0, -1).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

    const generativeModel = genAI.getGenerativeModel({
      model,
      ...(systemInstruction ? { systemInstruction } : {}),
    });

    let fullText = '';
    try {
      const chat = generativeModel.startChat({ history });
      const result = await chat.sendMessageStream(lastMessage?.content ?? '');

      for await (const chunk of result.stream) {
        if (signal?.aborted) {
          break;
        }
        const token = chunk.text();
        if (token) {
          fullText += token;
          callbacks.onToken(token);
        }
      }

      callbacks.onComplete(fullText);
    } catch (err) {
      if (signal?.aborted) {
        callbacks.onComplete(fullText);
        return;
      }
      callbacks.onError(err instanceof Error ? err : new Error(String(err)));
    }
  }
}
