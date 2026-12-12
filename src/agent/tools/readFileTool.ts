import * as fs from 'fs/promises';
import { resolveSafeWorkspacePath } from '../pathSandbox';
import { AgentTool, ToolContext } from '../toolRegistry';

const MAX_READ_CHARS = 12_000;

export class ReadFileTool implements AgentTool {
  readonly definition = {
    name: 'read_file',
    description:
      'Read the contents of a file inside the workspace with line numbers.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Workspace-relative file path to read.',
        },
        startLine: {
          type: 'number',
          description: 'Optional 1-based start line.',
        },
        endLine: {
          type: 'number',
          description: 'Optional 1-based inclusive end line.',
        },
      },
      required: ['path'],
    },
  };

  async execute(
    args: Record<string, unknown>,
    ctx: ToolContext
  ): Promise<string> {
    const relPath = String(args.path ?? '').trim();
    if (!relPath) {
      throw new Error('path is required.');
    }

    const fullPath = resolveSafeWorkspacePath(ctx.workspaceRoot, relPath);
    const raw = await fs.readFile(fullPath, 'utf8');
    const lines = raw.split(/\r?\n/);

    const start = Math.max(1, Number(args.startLine ?? 1));
    const end = Math.min(lines.length, Number(args.endLine ?? lines.length));
    const slice = lines.slice(start - 1, end);

    ctx.eventBus.emitActionLog({
      verb: 'Read',
      file: relPath,
      detail: `lines ${start}-${end}`,
    });

    const numbered = slice
      .map((line, idx) => `${start + idx}: ${line}`)
      .join('\n');

    return numbered.length > MAX_READ_CHARS
      ? `${numbered.slice(0, MAX_READ_CHARS)}\n... [truncated]`
      : numbered;
  }
}
