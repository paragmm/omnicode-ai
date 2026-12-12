import * as crypto from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';
import { cosineSimilarity, Embedder } from './embedder';

export interface RagChunk {
  relativePath: string;
  startLine: number;
  endLine: number;
  content: string;
  tokens: Map<string, number>;
  embedding?: number[];
}

export interface RetrievedChunk {
  relativePath: string;
  startLine: number;
  endLine: number;
  content: string;
  score: number;
}

export interface ProjectInstructions {
  files: string[];
  combinedText: string;
}

interface SerializedRagIndex {
  version: 1;
  fileHashes: Record<string, string>;
  chunks: Array<{
    relativePath: string;
    startLine: number;
    endLine: number;
    content: string;
    embedding?: number[];
  }>;
}

const SOURCE_GLOB = '**/*.{ts,tsx,js,jsx,py,html,css,scss,json,md,go,java,rs}';
const EXCLUDE_GLOB =
  '**/{node_modules,dist,out,.git,.vscode-test,coverage,.omnicode}/**';
const MAX_INDEX_FILES = 120;
const CHUNK_LINES = 60;
const CHUNK_OVERLAP = 10;
const MAX_INSTRUCTION_CHARS = 4500;

export function sha256(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'what', 'when', 'where',
  'which', 'who', 'how', 'why', 'are', 'was', 'were', 'been', 'have', 'has',
  'had', 'will', 'would', 'could', 'should', 'can', 'not', 'but', 'all', 'any',
  'make', 'create', 'write', 'file', 'today', 'latest', 'current', 'news',
  'about', 'into', 'your', 'our', 'please', 'tell', 'give', 'show', 'find',
]);

export function tokenize(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  const words = text.toLowerCase().match(/[a-z0-9_]{3,}/g);
  if (!words) {
    return counts;
  }
  for (const w of words) {
    if (STOPWORDS.has(w)) {
      continue;
    }
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  return counts;
}

export function chunkText(relativePath: string, text: string): RagChunk[] {
  const lines = text.split(/\r?\n/);
  const chunks: RagChunk[] = [];
  const step = Math.max(1, CHUNK_LINES - CHUNK_OVERLAP);

  for (let i = 0; i < lines.length; i += step) {
    const slice = lines.slice(i, i + CHUNK_LINES);
    const content = slice.join('\n').trim();
    if (!content) {
      continue;
    }
    chunks.push({
      relativePath,
      startLine: i + 1,
      endLine: Math.min(lines.length, i + slice.length),
      content,
      tokens: tokenize(`${relativePath} ${content}`),
    });
    if (i + CHUNK_LINES >= lines.length) {
      break;
    }
  }
  return chunks;
}

export class ProjectRagPipeline {
  private chunks: RagChunk[] = [];
  private fileHashes = new Map<string, string>();
  private indexedFileCount = 0;

  constructor(private readonly embedder?: Embedder) {}

  get stats(): { files: number; chunks: number; embeddedChunks: number } {
    const embeddedChunks = this.chunks.filter((c) => Boolean(c.embedding)).length;
    return {
      files: this.indexedFileCount,
      chunks: this.chunks.length,
      embeddedChunks,
    };
  }

  private getIndexFilePath(): string | undefined {
    const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    return root ? path.join(root, '.omnicode', 'rag-index.json') : undefined;
  }

  async loadFromDisk(indexPath?: string): Promise<boolean> {
    const target = indexPath ?? this.getIndexFilePath();
    if (!target) {
      return false;
    }
    try {
      const raw = await fs.readFile(target, 'utf8');
      const parsed = JSON.parse(raw) as SerializedRagIndex;
      if (parsed.version !== 1 || !Array.isArray(parsed.chunks)) {
        return false;
      }
      this.fileHashes = new Map(Object.entries(parsed.fileHashes ?? {}));
      this.chunks = parsed.chunks.map((c) => ({
        ...c,
        tokens: tokenize(`${c.relativePath} ${c.content}`),
      }));
      this.indexedFileCount = this.fileHashes.size;
      return true;
    } catch {
      return false;
    }
  }

  async saveToDisk(indexPath?: string): Promise<void> {
    const target = indexPath ?? this.getIndexFilePath();
    if (!target) {
      return;
    }
    const payload: SerializedRagIndex = {
      version: 1,
      fileHashes: Object.fromEntries(this.fileHashes.entries()),
      chunks: this.chunks.map((c) => ({
        relativePath: c.relativePath,
        startLine: c.startLine,
        endLine: c.endLine,
        content: c.content,
        ...(c.embedding ? { embedding: c.embedding } : {}),
      })),
    };
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, JSON.stringify(payload), 'utf8');
  }

  async indexWorkspace(): Promise<{ files: number; chunks: number }> {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders || folders.length === 0) {
      return { files: 0, chunks: 0 };
    }

    await this.loadFromDisk();

    const uris = await vscode.workspace.findFiles(
      SOURCE_GLOB,
      EXCLUDE_GLOB,
      MAX_INDEX_FILES
    );

    const existingByFile = new Map<string, RagChunk[]>();
    for (const c of this.chunks) {
      const arr = existingByFile.get(c.relativePath) ?? [];
      arr.push(c);
      existingByFile.set(c.relativePath, arr);
    }

    const nextChunks: RagChunk[] = [];
    const nextHashes = new Map<string, string>();
    let changed = false;

    for (const uri of uris) {
      try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        const text = Buffer.from(bytes).toString('utf8');
        if (text.length > 200_000) {
          continue;
        }
        const rel = vscode.workspace.asRelativePath(uri, false);
        const hash = sha256(text);
        nextHashes.set(rel, hash);

        if (this.fileHashes.get(rel) === hash && existingByFile.has(rel)) {
          nextChunks.push(...existingByFile.get(rel)!);
          continue;
        }

        changed = true;
        const fileChunks = chunkText(rel, text);
        if (this.embedder) {
          for (const ch of fileChunks) {
            ch.embedding = await this.embedder.embed(ch.content);
          }
        }
        nextChunks.push(...fileChunks);
      } catch {
        // Ignore unreadable files
      }
    }

    this.chunks = nextChunks;
    this.fileHashes = nextHashes;
    this.indexedFileCount = uris.length;

    if (changed) {
      await this.saveToDisk().catch(() => {});
    }

    return { files: this.indexedFileCount, chunks: this.chunks.length };
  }

  async updateFile(uri: vscode.Uri): Promise<void> {
    if (uri.scheme !== 'file') {
      return;
    }
    const rel = vscode.workspace.asRelativePath(uri, false);
    if (
      rel.includes('node_modules') ||
      rel.includes('/dist/') ||
      rel.includes('\\dist\\') ||
      rel.includes('.omnicode')
    ) {
      return;
    }

    this.chunks = this.chunks.filter((c) => c.relativePath !== rel);
    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      const text = Buffer.from(bytes).toString('utf8');
      if (text.length <= 200_000) {
        const hash = sha256(text);
        this.fileHashes.set(rel, hash);
        const fileChunks = chunkText(rel, text);
        if (this.embedder) {
          for (const ch of fileChunks) {
            ch.embedding = await this.embedder.embed(ch.content);
          }
        }
        this.chunks.push(...fileChunks);
      }
    } catch {
      this.fileHashes.delete(rel);
    }
    this.indexedFileCount = this.fileHashes.size;
    await this.saveToDisk().catch(() => {});
  }

  retrieve(query: string, topK = 4): RetrievedChunk[] {
    const queryTokens = tokenize(query);
    if (queryTokens.size === 0 || this.chunks.length === 0) {
      return [];
    }

    const scored: RetrievedChunk[] = [];
    for (const chunk of this.chunks) {
      let score = 0;
      for (const [term, qCount] of queryTokens.entries()) {
        const cCount = chunk.tokens.get(term) ?? 0;
        if (cCount > 0) {
          score += qCount * (1 + Math.log(cCount));
        }
      }
      if (score >= 1.5) {
        scored.push({
          relativePath: chunk.relativePath,
          startLine: chunk.startLine,
          endLine: chunk.endLine,
          content: chunk.content,
          score,
        });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK);
  }

  async retrieveHybrid(query: string, topK = 4): Promise<RetrievedChunk[]> {
    const bm25Hits = this.retrieve(query, topK * 2);
    if (!this.embedder || this.chunks.every((c) => !c.embedding)) {
      return bm25Hits.slice(0, topK);
    }

    const queryVec = await this.embedder.embed(query);
    if (!queryVec) {
      return bm25Hits.slice(0, topK);
    }

    const vecScored = this.chunks
      .filter((c) => Boolean(c.embedding))
      .map((c) => ({
        chunk: c,
        sim: cosineSimilarity(queryVec, c.embedding!),
      }))
      .sort((a, b) => b.sim - a.sim)
      .slice(0, topK * 2);

    const rrf = new Map<string, { item: RetrievedChunk; score: number }>();
    const addRank = (
      list: Array<{
        relativePath: string;
        startLine: number;
        endLine: number;
        content: string;
      }>,
      weight: number
    ) => {
      list.forEach((item, idx) => {
        const key = `${item.relativePath}:${item.startLine}`;
        const existing = rrf.get(key) ?? {
          item: { ...item, score: 0 },
          score: 0,
        };
        existing.score += weight * (1 / (60 + idx + 1));
        existing.item.score = existing.score;
        rrf.set(key, existing);
      });
    };

    addRank(
      vecScored.map((v) => v.chunk),
      0.7
    );
    addRank(bm25Hits, 0.3);

    return Array.from(rrf.values())
      .map((v) => v.item)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }

  getIndexReport(): string {
    const { files, chunks, embeddedChunks } = this.stats;
    const fileLines = Array.from(this.fileHashes.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([file, hash]) => `- \`${file}\` (\`${hash.slice(0, 10)}\`)`);

    return [
      '# OmniCode AI — Project RAG Index',
      '',
      `- **Indexed Files:** ${files}`,
      `- **Total Chunks:** ${chunks}`,
      `- **Vector-Embedded Chunks:** ${embeddedChunks}`,
      `- **Persistence:** \`.omnicode/rag-index.json\``,
      '',
      '## Files',
      ...(fileLines.length > 0 ? fileLines : ['_No files indexed yet._']),
    ].join('\n');
  }

  async loadProjectInstructions(): Promise<ProjectInstructions> {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders || folders.length === 0) {
      return { files: [], combinedText: '' };
    }

    const patterns = [
      '.omnicode/rules/**/*.md',
      '.agents/rules/**/*.md',
      '.plans/**/*.md',
      '*plan*.md',
      '*rule*.md',
      '*instruction*.md',
      'CLAUDE.md',
      'AGENTS.md',
      '.cursorrules',
    ];

    const seen = new Set<string>();
    const files: string[] = [];
    const parts: string[] = [];
    let totalChars = 0;

    for (const pattern of patterns) {
      const uris = await vscode.workspace.findFiles(pattern, EXCLUDE_GLOB, 5);
      for (const uri of uris) {
        const rel = vscode.workspace.asRelativePath(uri, false);
        if (seen.has(rel)) {
          continue;
        }
        seen.add(rel);
        try {
          const bytes = await vscode.workspace.fs.readFile(uri);
          const text = Buffer.from(bytes).toString('utf8').trim();
          if (!text) {
            continue;
          }
          const remaining = MAX_INSTRUCTION_CHARS - totalChars;
          if (remaining <= 0) {
            break;
          }
          const snippet =
            text.length > remaining ? `${text.slice(0, remaining)}\n...` : text;
          files.push(rel);
          parts.push(`### Instruction/Plan (${rel}):\n${snippet}`);
          totalChars += snippet.length;
        } catch {
          // Ignore unreadable files
        }
      }
    }

    return {
      files,
      combinedText: parts.join('\n\n'),
    };
  }
}
