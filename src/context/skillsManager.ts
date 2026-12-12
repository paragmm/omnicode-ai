import * as path from 'path';
import * as vscode from 'vscode';

export interface SkillEntry {
  name: string;
  relativePath: string;
  content: string;
}

export class SkillsManager {
  async listSkills(): Promise<SkillEntry[]> {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders || folders.length === 0) {
      return [];
    }

    const patterns = [
      '.omnicode/skills/*/SKILL.md',
      '.agents/skills/*/SKILL.md',
    ];
    const results: SkillEntry[] = [];
    const seen = new Set<string>();

    for (const pattern of patterns) {
      const uris = await vscode.workspace.findFiles(pattern, undefined, 20);
      for (const uri of uris) {
        const rel = vscode.workspace.asRelativePath(uri, false);
        if (seen.has(rel)) {
          continue;
        }
        seen.add(rel);
        try {
          const bytes = await vscode.workspace.fs.readFile(uri);
          const content = Buffer.from(bytes).toString('utf8').trim();
          const name = path.basename(path.dirname(rel));
          results.push({ name, relativePath: rel, content });
        } catch {
          // Ignore unreadable skill
        }
      }
    }

    return results;
  }

  async loadMatchingSkills(prompt: string): Promise<SkillEntry[]> {
    const all = await this.listSkills();
    if (all.length === 0) {
      return [];
    }
    const lower = prompt.toLowerCase();
    return all.filter(
      (s) =>
        lower.includes(`@skill:${s.name.toLowerCase()}`) ||
        lower.includes(s.name.toLowerCase())
    );
  }
}
