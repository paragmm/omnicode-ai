import * as fs from 'fs/promises';
import * as path from 'path';

export type ArtifactName =
  | 'implementation_plan.md'
  | 'task.md'
  | 'walkthrough.md';

export interface ArtifactInfo {
  name: string;
  filePath: string;
  size: number;
}

export class ArtifactManager {
  constructor(private readonly workspaceRoot: string) {}

  getSessionDir(sessionId: string): string {
    const safeSession = sessionId.replace(/[^a-zA-Z0-9_-]/g, '_');
    return path.join(this.workspaceRoot, '.omnicode', 'artifacts', safeSession);
  }

  async writeArtifact(
    sessionId: string,
    name: string,
    content: string
  ): Promise<ArtifactInfo> {
    const safeName = path.basename(name);
    const dir = this.getSessionDir(sessionId);
    await fs.mkdir(dir, { recursive: true });
    const filePath = path.join(dir, safeName);
    await fs.writeFile(filePath, content.trimEnd() + '\n', 'utf8');
    const stat = await fs.stat(filePath);
    return {
      name: safeName,
      filePath,
      size: stat.size,
    };
  }

  async readArtifact(sessionId: string, name: string): Promise<string | undefined> {
    const safeName = path.basename(name);
    const filePath = path.join(this.getSessionDir(sessionId), safeName);
    try {
      return await fs.readFile(filePath, 'utf8');
    } catch {
      return undefined;
    }
  }

  async listArtifacts(sessionId: string): Promise<ArtifactInfo[]> {
    const dir = this.getSessionDir(sessionId);
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      const results: ArtifactInfo[] = [];
      for (const entry of entries) {
        if (entry.isFile()) {
          const filePath = path.join(dir, entry.name);
          const stat = await fs.stat(filePath);
          results.push({
            name: entry.name,
            filePath,
            size: stat.size,
          });
        }
      }
      return results;
    } catch {
      return [];
    }
  }
}
