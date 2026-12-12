import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('vscode', () => ({
  workspace: {
    workspaceFolders: undefined,
    findFiles: async () => [],
    asRelativePath: (u: { fsPath?: string }) => u.fsPath ?? '',
  },
}));

import { cosineSimilarity } from '../context/embedder';
import { ProjectRagPipeline, sha256 } from '../context/ragPipeline';

describe('RagPipeline & Embedder', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs) {
      await fs.rm(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  it('computes cosine similarity and sha256 accurately', () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosineSimilarity([1, 0], [1, 2, 3])).toBe(0);
    expect(sha256('hello')).toBe(sha256('hello'));
    expect(sha256('hello')).not.toBe(sha256('world'));
  });

  it('persists and reloads RAG index from disk', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'omnicode-rag-'));
    tempDirs.push(dir);
    const indexPath = path.join(dir, 'rag-index.json');

    const rag = new ProjectRagPipeline();
    await rag.saveToDisk(indexPath);
    const loaded = await rag.loadFromDisk(indexPath);
    expect(loaded).toBe(true);
    expect(rag.getIndexReport()).toContain('OmniCode AI — Project RAG Index');
  });
});
