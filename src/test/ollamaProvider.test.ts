import { describe, expect, it, vi } from 'vitest';
import { OllamaOfflineError, OllamaProvider } from '../providers/ollamaProvider';

function createStreamResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, { status });
}

describe('OllamaProvider', () => {
  it('lists installed models from /api/tags', async () => {
    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          models: [{ name: 'qwen2.5-coder:7b' }, { name: 'llama3.2:3b' }],
        }),
        { status: 200 }
      )
    ) as unknown as typeof fetch;

    const provider = new OllamaProvider(() => 'http://localhost:11434', mockFetch);
    const models = await provider.listModels();

    expect(models).toEqual(['qwen2.5-coder:7b', 'llama3.2:3b']);
    expect(mockFetch).toHaveBeenCalledWith('http://localhost:11434/api/tags', {
      method: 'GET',
    });
  });

  it('throws OllamaOfflineError when server is unreachable', async () => {
    const mockFetch = vi.fn(async () => {
      throw new TypeError('fetch failed');
    }) as unknown as typeof fetch;

    const provider = new OllamaProvider(() => 'http://localhost:11434', mockFetch);
    await expect(provider.listModels()).rejects.toBeInstanceOf(OllamaOfflineError);
  });

  it('streams NDJSON tokens even when chunks split across lines', async () => {
    const ndjsonChunks = [
      '{"message":{"content":"Hello "},"done":false}\n{"message":{"con',
      'tent":"world!"},"done":false}\n{"done":true}\n',
    ];
    const mockFetch = vi.fn(async () =>
      createStreamResponse(ndjsonChunks)
    ) as unknown as typeof fetch;

    const provider = new OllamaProvider(() => 'http://localhost:11434', mockFetch);
    const tokens: string[] = [];
    let completed = '';

    await provider.streamChat(
      [{ role: 'user', content: 'hi' }],
      'qwen2.5-coder:7b',
      {
        onToken: (t) => tokens.push(t),
        onComplete: (full) => {
          completed = full;
        },
        onError: (err) => {
          throw err;
        },
      }
    );

    expect(tokens).toEqual(['Hello ', 'world!']);
    expect(completed).toBe('Hello world!');
  });

  it('extracts inline JSON tool calls emitted in text', async () => {
    const ndjsonChunks = [
      '{"message":{"content":"### Task\\n{\\"name\\": \\"web_search\\", \\"arguments\\": {\\"query\\": \\"Kolkata news\\"}}"},"done":true}\n',
    ];
    const mockFetch = vi.fn(async () =>
      createStreamResponse(ndjsonChunks)
    ) as unknown as typeof fetch;

    const provider = new OllamaProvider(() => 'http://localhost:11434', mockFetch);
    let capturedCalls: unknown[] = [];

    await provider.streamChat(
      [{ role: 'user', content: 'news' }],
      'qwen2.5-coder:7b',
      {
        onToken: () => {},
        onToolCalls: (calls) => {
          capturedCalls = calls;
        },
        onComplete: () => {},
        onError: (err) => {
          throw err;
        },
      },
      undefined,
      [
        {
          name: 'web_search',
          description: 'Search web',
          parameters: { type: 'object', properties: {} },
        },
      ]
    );

    expect(capturedCalls).toHaveLength(1);
    expect(capturedCalls[0]).toMatchObject({
      name: 'web_search',
      arguments: { query: 'Kolkata news' },
    });
  });
});
