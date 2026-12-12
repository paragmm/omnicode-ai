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
    if (this.id === 'openrouter') {
      return [
        'anthropic/claude-3.5-sonnet',
        'openai/gpt-4o',
        'google/gemini-2.0-flash-001',
        'qwen/qwen-2.5-coder-32b-instruct',
        'deepseek/deepseek-chat',
      ];
    }
    return ['gpt-4o', 'gpt-4o-mini', 'o3-mini', 'gpt-4-turbo'];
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
    return [
      'claude-3-7-sonnet-latest',
      'claude-3-5-sonnet-latest',
      'claude-3-5-haiku-latest',
    ];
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
    return [
      'gemini-2.5-flash',
      'gemini-2.5-pro',
      'gemini-2.0-flash',
      'gemini-1.5-pro',
    ];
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
