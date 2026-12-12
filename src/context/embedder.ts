export interface EmbedderOptions {
  getOllamaBaseUrl: () => string;
  fetchImpl?: typeof fetch;
}

const PREFERRED_EMBED_MODELS = [
  'nomic-embed-text',
  'qwen3-embedding',
  'mxbai-embed-large',
  'all-minilm',
];

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export class Embedder {
  private readonly fetchImpl: typeof fetch;
  private cachedModel: string | null | undefined = undefined;

  constructor(private readonly options: EmbedderOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async detectOllamaEmbeddingModel(): Promise<string | null> {
    if (this.cachedModel !== undefined) {
      return this.cachedModel;
    }
    try {
      const res = await this.fetchImpl(
        `${this.options.getOllamaBaseUrl()}/api/tags`
      );
      if (!res.ok) {
        this.cachedModel = null;
        return null;
      }
      const data = (await res.json()) as {
        models?: Array<{ name?: string }>;
      };
      const names = (data.models ?? []).map((m) => m.name ?? '');
      for (const pref of PREFERRED_EMBED_MODELS) {
        const found = names.find((n) => n.toLowerCase().includes(pref));
        if (found) {
          this.cachedModel = found;
          return found;
        }
      }
    } catch {
      // Ollama offline
    }
    this.cachedModel = null;
    return null;
  }

  async embed(text: string): Promise<number[] | undefined> {
    const model = await this.detectOllamaEmbeddingModel();
    if (!model) {
      return undefined;
    }
    try {
      const res = await this.fetchImpl(
        `${this.options.getOllamaBaseUrl()}/api/embeddings`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, prompt: text.slice(0, 2000) }),
        }
      );
      if (!res.ok) {
        return undefined;
      }
      const data = (await res.json()) as { embedding?: number[] };
      return Array.isArray(data.embedding) ? data.embedding : undefined;
    } catch {
      return undefined;
    }
  }
}
