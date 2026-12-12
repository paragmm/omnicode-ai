import {
  ChatMessage,
  LLMProvider,
  StreamCallbacks,
  ToolCall,
  ToolDefinition,
} from './baseProvider';

export interface OllamaTagResponse {
  models?: Array<{
    name: string;
    model?: string;
    size?: number;
  }>;
}

export interface OllamaToolCall {
  function?: {
    name?: string;
    arguments?: Record<string, unknown>;
  };
}

export interface OllamaChatChunk {
  message?: {
    role?: string;
    content?: string;
    tool_calls?: OllamaToolCall[];
  };
  done?: boolean;
  error?: string;
}

export class OllamaOfflineError extends Error {
  constructor(baseUrl: string, cause?: unknown) {
    super(
      `Cannot connect to Ollama at ${baseUrl}. Ensure Ollama is installed and running ("ollama serve").`
    );
    this.name = 'OllamaOfflineError';
    if (cause instanceof Error) {
      this.cause = cause;
    }
  }
}

export class OllamaProvider implements LLMProvider {
  readonly id = 'ollama';

  constructor(
    private readonly getBaseUrl: () => string,
    private readonly fetchImpl: typeof fetch = fetch
  ) {}

  async checkHealth(): Promise<boolean> {
    try {
      const res = await this.fetchImpl(`${this.getBaseUrl()}/api/tags`, {
        method: 'GET',
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async listModels(): Promise<string[]> {
    const baseUrl = this.getBaseUrl();
    let res: Response;
    try {
      res = await this.fetchImpl(`${baseUrl}/api/tags`, {
        method: 'GET',
      });
    } catch (err) {
      throw new OllamaOfflineError(baseUrl, err);
    }

    if (!res.ok) {
      throw new Error(`Ollama /api/tags failed with status ${res.status}`);
    }

    const data = (await res.json()) as OllamaTagResponse;
    if (!Array.isArray(data.models)) {
      return [];
    }
    return data.models
      .map((m) => m.name || m.model || '')
      .filter((name) => name.length > 0);
  }

  async streamChat(
    messages: ChatMessage[],
    model: string,
    callbacks: StreamCallbacks,
    signal?: AbortSignal,
    tools?: ToolDefinition[]
  ): Promise<void> {
    const baseUrl = this.getBaseUrl();
    const mappedMessages = messages.map((m) => {
      if (m.role === 'tool') {
        return { role: 'tool', content: m.content };
      }
      if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
        return {
          role: 'assistant',
          content: m.content,
          tool_calls: m.toolCalls.map((tc) => ({
            function: { name: tc.name, arguments: tc.arguments },
          })),
        };
      }
      return { role: m.role, content: m.content };
    });

    const payload: Record<string, unknown> = {
      model,
      messages: mappedMessages,
      stream: true,
    };
    if (tools && tools.length > 0) {
      payload.tools = tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      }));
    }

    let res: Response;
    try {
      res = await this.fetchImpl(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal,
      });
    } catch (err) {
      if (isAbortError(err)) {
        callbacks.onComplete('');
        return;
      }
      const offlineErr = new OllamaOfflineError(baseUrl, err);
      callbacks.onError(offlineErr);
      return;
    }

    if (!res.ok) {
      const errorText = await res.text().catch(() => '');
      callbacks.onError(
        new Error(
          `Ollama chat error (${res.status}): ${errorText || res.statusText}`
        )
      );
      return;
    }

    if (!res.body) {
      callbacks.onError(new Error('Ollama response body is empty.'));
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let fullText = '';
    const collectedToolCalls: ToolCall[] = [];

    const handleChunk = (chunk: OllamaChatChunk): void => {
      if (chunk.error) {
        throw new Error(chunk.error);
      }
      const token = chunk.message?.content ?? '';
      if (token) {
        fullText += token;
        callbacks.onToken(token);
      }
      if (Array.isArray(chunk.message?.tool_calls)) {
        for (const tc of chunk.message.tool_calls) {
          if (tc.function?.name) {
            collectedToolCalls.push({
              id: `ollama-tc-${Date.now()}-${collectedToolCalls.length}`,
              name: tc.function.name,
              arguments: tc.function.arguments ?? {},
            });
          }
        }
      }
    };

    try {
      while (true) {
        if (signal?.aborted) {
          await reader.cancel().catch(() => {});
          callbacks.onComplete(fullText);
          return;
        }

        const { done, value } = await reader.read();
        if (done) {
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) {
            continue;
          }
          handleChunk(JSON.parse(line) as OllamaChatChunk);
        }
      }

      if (buffer.trim()) {
        handleChunk(JSON.parse(buffer.trim()) as OllamaChatChunk);
      }

      if (collectedToolCalls.length === 0 && tools && tools.length > 0) {
        const fallbackCalls = extractFallbackToolCalls(
          fullText,
          new Set(tools.map((t) => t.name))
        );
        collectedToolCalls.push(...fallbackCalls);
      }

      if (collectedToolCalls.length > 0) {
        callbacks.onToolCalls?.(collectedToolCalls);
      }
      callbacks.onComplete(fullText);
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) {
        callbacks.onComplete(fullText);
        return;
      }
      callbacks.onError(err instanceof Error ? err : new Error(String(err)));
    } finally {
      reader.releaseLock();
    }
  }
}

function extractFallbackToolCalls(
  text: string,
  allowedNames: Set<string>
): ToolCall[] {
  const calls: ToolCall[] = [];
  const candidates: string[] = [];

  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(text)) !== null) {
    candidates.push(match[1].trim());
  }

  // Also scan for inline JSON objects like {"name": "web_search", "arguments": {...}}
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') {
      let depth = 0;
      let inStr = false;
      let esc = false;
      for (let j = i; j < text.length; j++) {
        const ch = text[j];
        if (esc) {
          esc = false;
          continue;
        }
        if (ch === '\\' && inStr) {
          esc = true;
          continue;
        }
        if (ch === '"') {
          inStr = !inStr;
          continue;
        }
        if (!inStr) {
          if (ch === '{') depth += 1;
          else if (ch === '}') {
            depth -= 1;
            if (depth === 0) {
              candidates.push(text.slice(i, j + 1));
              i = j;
              break;
            }
          }
        }
      }
    }
  }

  const seen = new Set<string>();
  for (const raw of candidates) {
    if (seen.has(raw)) {
      continue;
    }
    seen.add(raw);
    try {
      const parsed = JSON.parse(raw) as {
        name?: string;
        arguments?: Record<string, unknown>;
      };
      if (parsed.name && allowedNames.has(parsed.name)) {
        calls.push({
          id: `ollama-fb-${Date.now()}-${calls.length}`,
          name: parsed.name,
          arguments: parsed.arguments ?? {},
        });
      }
    } catch {
      // Ignore non-JSON blocks
    }
  }
  return calls;
}

function isAbortError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'AbortError' || err.message.toLowerCase().includes('aborted'))
  );
}
