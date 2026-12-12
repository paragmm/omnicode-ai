import * as fs from 'fs/promises';
import * as path from 'path';
import { resolveSafeWorkspacePath } from '../pathSandbox';
import { AgentTool, ToolContext } from '../toolRegistry';

const IGNORE_DIRS = new Set([
  'node_modules',
  'dist',
  'out',
  '.git',
  '.vscode-test',
  'coverage',
]);

export class ListDirTool implements AgentTool {
  readonly definition = {
    name: 'list_dir',
    description:
      'List files and subdirectories inside a workspace directory (relative path, "." for root).',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Workspace-relative directory path (default ".").',
        },
      },
      required: [],
    },
  };

  async execute(
    args: Record<string, unknown>,
    ctx: ToolContext
  ): Promise<string> {
    const relPath = String(args.path ?? '.').trim() || '.';
    const fullPath = resolveSafeWorkspacePath(ctx.workspaceRoot, relPath);
    const entries = await fs.readdir(fullPath, { withFileTypes: true });

    const formatted = entries
      .filter((e) => !IGNORE_DIRS.has(e.name))
      .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
      .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));

    ctx.eventBus.emitActionLog({
      verb: 'Read',
      file: relPath,
      detail: `${formatted.length} items`,
    });

    return formatted.join('\n') || '(empty directory)';
  }
}

export class SearchFilesTool implements AgentTool {
  readonly definition = {
    name: 'search_files',
    description:
      'Search for a text or regex pattern across workspace source files.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Text or regex pattern to search for.',
        },
        path: {
          type: 'string',
          description: 'Optional relative subdirectory to restrict search.',
        },
      },
      required: ['query'],
    },
  };

  async execute(
    args: Record<string, unknown>,
    ctx: ToolContext
  ): Promise<string> {
    const query = String(args.query ?? '').trim();
    if (!query) {
      throw new Error('query is required.');
    }
    const relSubdir = String(args.path ?? '.').trim() || '.';
    const startDir = resolveSafeWorkspacePath(ctx.workspaceRoot, relSubdir);

    let regex: RegExp;
    try {
      regex = new RegExp(query, 'i');
    } catch {
      regex = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    }

    const matches: string[] = [];
    await this.walkAndSearch(ctx.workspaceRoot, startDir, regex, matches, 40);

    ctx.eventBus.emitActionLog({
      verb: 'Search',
      file: query,
      detail: `${matches.length} match(es)`,
    });

    return matches.length > 0 ? matches.join('\n') : 'No matches found.';
  }

  private async walkAndSearch(
    root: string,
    dir: string,
    regex: RegExp,
    matches: string[],
    limit: number
  ): Promise<void> {
    if (matches.length >= limit) {
      return;
    }
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (matches.length >= limit) {
        return;
      }
      if (IGNORE_DIRS.has(entry.name)) {
        continue;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await this.walkAndSearch(root, full, regex, matches, limit);
      } else if (entry.isFile()) {
        try {
          const stat = await fs.stat(full);
          if (stat.size > 200_000) {
            continue;
          }
          const content = await fs.readFile(full, 'utf8');
          const lines = content.split(/\r?\n/);
          const rel = path.relative(root, full).replace(/\\/g, '/');
          for (let i = 0; i < lines.length; i++) {
            if (regex.test(lines[i])) {
              matches.push(`${rel}:${i + 1}: ${lines[i].trim().slice(0, 140)}`);
              if (matches.length >= limit) {
                return;
              }
            }
          }
        } catch {
          // Ignore binary/unreadable files
        }
      }
    }
  }
}
