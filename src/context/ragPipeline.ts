import * as vscode from 'vscode';

export interface RagChunk {
  relativePath: string;
  startLine: number;
  endLine: number;
  content: string;
  tokens: Map<string, number>;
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

const SOURCE_GLOB = '**/*.{ts,tsx,js,jsx,py,html,css,scss,json,md,go,java,rs}';
const EXCLUDE_GLOB = '**/{node_modules,dist,out,.git,.vscode-test,coverage}/**';
const MAX_INDEX_FILES = 120;
const CHUNK_LINES = 60;
const CHUNK_OVERLAP = 10;
const MAX_INSTRUCTION_CHARS = 4500;

export function tokenize(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  const words = text.toLowerCase().match(/[a-z0-9_]{2,}/g);
  if (!words) {
    return counts;
  }
  for (const w of words) {
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  return counts;
}

export function chunkText(
  relativePath: string,
  text: string
): RagChunk[] {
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
  private indexedFileCount = 0;

  get stats(): { files: number; chunks: number } {
    return { files: this.indexedFileCount, chunks: this.chunks.length };
  }

  async indexWorkspace(): Promise<{ files: number; chunks: number }> {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders || folders.length === 0) {
      return { files: 0, chunks: 0 };
    }

    const uris = await vscode.workspace.findFiles(
      SOURCE_GLOB,
      EXCLUDE_GLOB,
      MAX_INDEX_FILES
    );

    const nextChunks: RagChunk[] = [];
    for (const uri of uris) {
      try {
        const bytes = await vscode.workspace.fs.readFile(uri);
        const text = Buffer.from(bytes).toString('utf8');
        if (text.length > 200_000) {
          continue;
        }
        const rel = vscode.workspace.asRelativePath(uri, false);
        nextChunks.push(...chunkText(rel, text));
      } catch {
        // Ignore unreadable files
      }
    }

    this.chunks = nextChunks;
    this.indexedFileCount = uris.length;
    return this.stats;
  }

  async updateFile(uri: vscode.Uri): Promise<void> {
    if (uri.scheme !== 'file') {
      return;
    }
    const rel = vscode.workspace.asRelativePath(uri, false);
    if (
      rel.includes('node_modules') ||
      rel.includes('/dist/') ||
      rel.includes('\\dist\\')
    ) {
      return;
    }

    this.chunks = this.chunks.filter((c) => c.relativePath !== rel);
    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      const text = Buffer.from(bytes).toString('utf8');
      if (text.length <= 200_000) {
        this.chunks.push(...chunkText(rel, text));
      }
    } catch {
      // File may have been deleted
    }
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
      if (score > 0) {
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

  async loadProjectInstructions(): Promise<ProjectInstructions> {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders || folders.length === 0) {
      return { files: [], combinedText: '' };
    }

    const patterns = [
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
