import * as fs from 'fs/promises';
import * as vscode from 'vscode';
import {
  formatDiagnosticsForPrompt,
  getDocumentDiagnostics,
} from '../../context/diagnosticsReader';
import { resolveSafeWorkspacePath } from '../pathSandbox';
import { AgentTool, ToolContext } from '../toolRegistry';

export class EditFileTool implements AgentTool {
  readonly definition = {
    name: 'edit_file',
    description:
      'Replace an exact target snippet inside an existing workspace file and check diagnostics.',
    parameters: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description: 'Workspace-relative file path to edit.',
        },
        target: {
          type: 'string',
          description: 'Exact existing text in the file to replace.',
        },
        replacement: {
          type: 'string',
          description: 'New text to replace the target with.',
        },
      },
      required: ['path', 'target', 'replacement'],
    },
  };

  async execute(
    args: Record<string, unknown>,
    ctx: ToolContext
  ): Promise<string> {
    const relPath = String(args.path ?? '').trim();
    const target = String(args.target ?? '');
    const replacement = String(args.replacement ?? '');
    if (!relPath || !target) {
      throw new Error('path and target are required.');
    }

    const fullPath = resolveSafeWorkspacePath(ctx.workspaceRoot, relPath);
    const original = await fs.readFile(fullPath, 'utf8');

    if (!original.includes(target)) {
      throw new Error(
        `Target snippet not found in ${relPath}. Read the file first to get exact text.`
      );
    }

    const updated = original.replace(target, replacement);
    await fs.writeFile(fullPath, updated, 'utf8');

    const added = replacement.split(/\r?\n/).length;
    const removed = target.split(/\r?\n/).length;

    ctx.stagingManager?.recordChange({
      relativePath: relPath,
      fullPath,
      status: 'modified',
      originalContent: original,
      addedLines: added,
      removedLines: removed,
    });

    ctx.eventBus.emitActionLog({
      verb: 'Updated',
      file: relPath,
      detail: `+${added} -${removed}`,
    });

    if (typeof vscode.Uri?.file === 'function' && vscode.workspace?.openTextDocument) {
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

      if (diags.length > 0) {
        return `Edited ${relPath} (+${added} -${removed}).\n${formatDiagnosticsForPrompt(
          diags,
          relPath
        )}`;
      }
    }

    return `Edited ${relPath} (+${added} -${removed}) — 0 errors.`;
  }
}
