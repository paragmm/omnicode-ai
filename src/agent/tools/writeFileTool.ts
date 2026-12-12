import * as fs from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';
import {
  formatDiagnosticsForPrompt,
  getDocumentDiagnostics,
} from '../../context/diagnosticsReader';
import { resolveSafeWorkspacePath } from '../pathSandbox';
import { AgentTool, ToolContext } from '../toolRegistry';

export class WriteFileTool implements AgentTool {
  readonly definition = {
    name: 'write_file',
    description:
      'Create a new file or overwrite an existing file in the workspace and check diagnostics.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Workspace-relative file path to create or overwrite.',
        },
        content: {
          type: 'string',
          description: 'Complete file contents to write.',
        },
      },
      required: ['path', 'content'],
    },
  };

  async execute(
    args: Record<string, unknown>,
    ctx: ToolContext
  ): Promise<string> {
    const relPath = String(args.path ?? '').trim();
    const content = String(args.content ?? '');
    if (!relPath) {
      throw new Error('path is required.');
    }

    const fullPath = resolveSafeWorkspacePath(ctx.workspaceRoot, relPath);
    let existed = false;
    let previousContent: string | undefined;
    try {
      previousContent = await fs.readFile(fullPath, 'utf8');
      existed = true;
    } catch {
      existed = false;
    }

    const finalContent = content.trimEnd() + '\n';
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, finalContent, 'utf8');

    ctx.stagingManager?.recordChange({
      relativePath: relPath,
      fullPath,
      status: existed ? 'modified' : 'created',
      originalContent: previousContent,
      addedLines: finalContent.split(/\r?\n/).length,
      removedLines: previousContent ? previousContent.split(/\r?\n/).length : 0,
    });

    ctx.eventBus.emitActionLog({
      verb: existed ? 'Updated' : 'Created',
      file: relPath,
    });

    const uri = vscode.Uri.file(fullPath);
    const doc = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(doc, { preview: false });

    await new Promise((r) => setTimeout(r, 450));
    const diags = getDocumentDiagnostics(uri, true);
    const errors = diags.filter((d) => d.severity === 'Error').length;
    const warnings = diags.filter((d) => d.severity === 'Warning').length;

    ctx.eventBus.emitActionLog({
      verb: 'Checked',
      file: relPath,
      detail: `${errors} error(s), ${warnings} warning(s)`,
      isError: errors > 0,
    });

    const diagReport =
      diags.length > 0
        ? `\n${formatDiagnosticsForPrompt(diags, relPath)}`
        : ' (0 errors, 0 warnings)';

    return `${existed ? 'Updated' : 'Created'} ${relPath}${diagReport}`;
  }
}
