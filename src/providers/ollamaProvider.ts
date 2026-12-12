import { ChatMessage, LLMProvider, StreamCallbacks } from './baseProvider';

export interface OllamaTagResponse {
  models?: Array<{
    name: string;
    model?: string;
    size?: number;
  }>;
}

export interface OllamaChatChunk {
  message?: {
    role?: string;
    content?: string;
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
    signal?: AbortSignal
  ): Promise<void> {
    const baseUrl = this.getBaseUrl();
    let res: Response;
    try {
      res = await this.fetchImpl(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          stream: true,
        }),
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
          const chunk = JSON.parse(line) as OllamaChatChunk;
          if (chunk.error) {
            throw new Error(chunk.error);
          }
          const token = chunk.message?.content ?? '';
          if (token) {
            fullText += token;
            callbacks.onToken(token);
          }
        }
      }

      if (buffer.trim()) {
        const chunk = JSON.parse(buffer.trim()) as OllamaChatChunk;
        if (chunk.error) {
          throw new Error(chunk.error);
        }
        const token = chunk.message?.content ?? '';
        if (token) {
          fullText += token;
          callbacks.onToken(token);
        }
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

function isAbortError(err: unknown): boolean {
  return (
    err instanceof Error &&
    (err.name === 'AbortError' || err.message.toLowerCase().includes('aborted'))
  );
}
