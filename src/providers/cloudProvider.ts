import Anthropic from '@anthropic-ai/sdk';
import { GoogleGenerativeAI, SchemaType } from '@google/generative-ai';
import OpenAI from 'openai';
import {
  ChatMessage,
  LLMProvider,
  StreamCallbacks,
  ToolCall,
  ToolDefinition,
} from './baseProvider';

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
    signal?: AbortSignal,
    tools?: ToolDefinition[]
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

    const mappedMessages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] =
      messages.map((m) => {
        if (m.role === 'tool') {
          return {
            role: 'tool',
            tool_call_id: m.toolCallId ?? '',
            content: m.content,
          };
        }
        if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
          return {
            role: 'assistant',
            content: m.content || null,
            tool_calls: m.toolCalls.map((tc) => ({
              id: tc.id,
              type: 'function' as const,
              function: {
                name: tc.name,
                arguments: JSON.stringify(tc.arguments),
              },
            })),
          };
        }
        return { role: m.role, content: m.content };
      });

    const openAiTools =
      tools && tools.length > 0
        ? tools.map((t) => ({
            type: 'function' as const,
            function: {
              name: t.name,
              description: t.description,
              parameters: t.parameters,
            },
          }))
        : undefined;

    let fullText = '';
    const toolBuilders = new Map<
      number,
      { id: string; name: string; argsJson: string }
    >();

    try {
      const stream = await client.chat.completions.create(
        {
          model,
          messages: mappedMessages,
          ...(openAiTools ? { tools: openAiTools, tool_choice: 'auto' } : {}),
          stream: true,
        },
        { signal }
      );

      for await (const chunk of stream) {
        if (signal?.aborted) {
          break;
        }
        const delta = chunk.choices[0]?.delta;
        const token = delta?.content ?? '';
        if (token) {
          fullText += token;
          callbacks.onToken(token);
        }
        if (Array.isArray(delta?.tool_calls)) {
          for (const tcDelta of delta.tool_calls) {
            const idx = tcDelta.index;
            const existing = toolBuilders.get(idx) ?? {
              id: tcDelta.id ?? `openai-tc-${idx}`,
              name: tcDelta.function?.name ?? '',
              argsJson: '',
            };
            if (tcDelta.id) {
              existing.id = tcDelta.id;
            }
            if (tcDelta.function?.name) {
              existing.name = tcDelta.function.name;
            }
            if (tcDelta.function?.arguments) {
              existing.argsJson += tcDelta.function.arguments;
            }
            toolBuilders.set(idx, existing);
          }
        }
      }

      if (toolBuilders.size > 0) {
        const parsedCalls: ToolCall[] = [];
        for (const builder of toolBuilders.values()) {
          let args: Record<string, unknown> = {};
          try {
            args = builder.argsJson ? JSON.parse(builder.argsJson) : {};
          } catch {
            args = {};
          }
          if (builder.name) {
            parsedCalls.push({
              id: builder.id,
              name: builder.name,
              arguments: args,
            });
          }
        }
        if (parsedCalls.length > 0) {
          callbacks.onToolCalls?.(parsedCalls);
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
    signal?: AbortSignal,
    tools?: ToolDefinition[]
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

    const conversation: Anthropic.MessageParam[] = messages
      .filter((m) => m.role !== 'system')
      .map((m) => {
        if (m.role === 'tool') {
          return {
            role: 'user',
            content: [
              {
                type: 'tool_result',
                tool_use_id: m.toolCallId ?? '',
                content: m.content,
              },
            ],
          };
        }
        if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
          const blocks: Anthropic.ContentBlockParam[] = [];
          if (m.content) {
            blocks.push({ type: 'text', text: m.content });
          }
          for (const tc of m.toolCalls) {
            blocks.push({
              type: 'tool_use',
              id: tc.id,
              name: tc.name,
              input: tc.arguments,
            });
          }
          return { role: 'assistant', content: blocks };
        }
        return {
          role: m.role as 'user' | 'assistant',
          content: m.content,
        };
      });

    const anthropicTools: Anthropic.Tool[] | undefined =
      tools && tools.length > 0
        ? tools.map((t) => ({
            name: t.name,
            description: t.description,
            input_schema: t.parameters as Anthropic.Tool.InputSchema,
          }))
        : undefined;

    let fullText = '';
    try {
      const stream = client.messages.stream(
        {
          model,
          max_tokens: 4096,
          system: systemPrompt || undefined,
          messages: conversation,
          ...(anthropicTools ? { tools: anthropicTools } : {}),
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

      const finalMsg = await stream.finalMessage();
      const toolCalls: ToolCall[] = [];
      for (const block of finalMsg.content) {
        if (block.type === 'tool_use') {
          toolCalls.push({
            id: block.id,
            name: block.name,
            arguments: (block.input as Record<string, unknown>) ?? {},
          });
        }
      }
      if (toolCalls.length > 0) {
        callbacks.onToolCalls?.(toolCalls);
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
    signal?: AbortSignal,
    tools?: ToolDefinition[]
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
    const contents = nonSystem.map((m) => {
      if (m.role === 'tool') {
        return {
          role: 'function',
          parts: [
            {
              functionResponse: {
                name: m.toolName ?? 'tool',
                response: { result: m.content },
              },
            },
          ],
        };
      }
      if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
        const parts: Array<Record<string, unknown>> = [];
        if (m.content) {
          parts.push({ text: m.content });
        }
        for (const tc of m.toolCalls) {
          parts.push({
            functionCall: {
              name: tc.name,
              args: tc.arguments,
            },
          });
        }
        return { role: 'model', parts };
      }
      return {
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      };
    });

    const geminiTools =
      tools && tools.length > 0
        ? [
            {
              functionDeclarations: tools.map((t) => ({
                name: t.name,
                description: t.description,
                parameters: {
                  type: SchemaType.OBJECT,
                  properties:
                    ((t.parameters as { properties?: Record<string, unknown> })
                      ?.properties as Record<string, never>) ?? {},
                  required:
                    (t.parameters as { required?: string[] })?.required ?? [],
                },
              })),
            },
          ]
        : undefined;

    const generativeModel = genAI.getGenerativeModel({
      model,
      ...(systemInstruction ? { systemInstruction } : {}),
      ...(geminiTools ? { tools: geminiTools } : {}),
    });

    let fullText = '';
    const collectedCalls: ToolCall[] = [];
    try {
      const result = await generativeModel.generateContentStream({
        contents: contents as never,
      });

      for await (const chunk of result.stream) {
        if (signal?.aborted) {
          break;
        }
        const token = chunk.text();
        if (token) {
          fullText += token;
          callbacks.onToken(token);
        }
        const fCalls = chunk.functionCalls?.();
        if (fCalls && fCalls.length > 0) {
          for (const fc of fCalls) {
            collectedCalls.push({
              id: `gemini-tc-${Date.now()}-${collectedCalls.length}`,
              name: fc.name,
              arguments: (fc.args as Record<string, unknown>) ?? {},
            });
          }
        }
      }

      if (collectedCalls.length > 0) {
        callbacks.onToolCalls?.(collectedCalls);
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
