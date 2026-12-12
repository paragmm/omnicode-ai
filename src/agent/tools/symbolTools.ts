import * as vscode from 'vscode';
import {
  findDefinition,
  findReferences,
  getFileSymbols,
} from '../../context/symbolResolver';
import { resolveSafeWorkspacePath } from '../pathSandbox';
import { AgentTool, ToolContext } from '../toolRegistry';

export class GetFileSymbolsTool implements AgentTool {
  readonly definition = {
    name: 'get_file_symbols',
    description:
      'List all functions, classes, interfaces, and methods in a workspace file using LSP.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Workspace-relative file path.',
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
    const symbols = await getFileSymbols(vscode.Uri.file(fullPath));

    ctx.eventBus.emitActionLog({
      verb: 'Read',
      file: relPath,
      detail: `${symbols.length} symbol(s)`,
    });

    if (symbols.length === 0) {
      return `No symbols found in ${relPath}.`;
    }
    return symbols
      .map((s) => `${s.kind} ${s.name} (lines ${s.startLine}-${s.endLine})`)
      .join('\n');
  }
}

export class FindDefinitionTool implements AgentTool {
  readonly definition = {
    name: 'find_definition',
    description:
      'Find the definition location of a symbol at a given file, line, and column.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Workspace-relative file path.' },
        line: { type: 'number', description: '1-based line number.' },
        character: { type: 'number', description: '0-based column offset.' },
      },
      required: ['path', 'line'],
    },
  };

  async execute(
    args: Record<string, unknown>,
    ctx: ToolContext
  ): Promise<string> {
    const relPath = String(args.path ?? '').trim();
    const line = Number(args.line ?? 1);
    const character = Number(args.character ?? 0);
    const fullPath = resolveSafeWorkspacePath(ctx.workspaceRoot, relPath);
    const locs = await findDefinition(vscode.Uri.file(fullPath), line, character);

    if (locs.length === 0) {
      return 'No definition found.';
    }
    return locs.map((l) => `${l.relativePath}:${l.line}:${l.column}`).join('\n');
  }
}

export class FindReferencesTool implements AgentTool {
  readonly definition = {
    name: 'find_references',
    description:
      'Find all references/callers of a symbol at a given file, line, and column.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Workspace-relative file path.' },
        line: { type: 'number', description: '1-based line number.' },
        character: { type: 'number', description: '0-based column offset.' },
      },
      required: ['path', 'line'],
    },
  };

  async execute(
    args: Record<string, unknown>,
    ctx: ToolContext
  ): Promise<string> {
    const relPath = String(args.path ?? '').trim();
    const line = Number(args.line ?? 1);
    const character = Number(args.character ?? 0);
    const fullPath = resolveSafeWorkspacePath(ctx.workspaceRoot, relPath);
    const locs = await findReferences(vscode.Uri.file(fullPath), line, character);

    if (locs.length === 0) {
      return 'No references found.';
    }
    return locs.map((l) => `${l.relativePath}:${l.line}:${l.column}`).join('\n');
  }
}
