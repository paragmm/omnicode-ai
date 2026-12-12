import * as vscode from 'vscode';
import {
  formatDiagnosticsForPrompt,
  getDocumentDiagnostics,
} from '../context/diagnosticsReader';
import {
  formatEditorContextForPrompt,
  getEditorContext,
} from '../context/editorContext';

export interface ChatPromptTarget {
  focusAndSendPrompt(prompt: string, systemPrompt?: string): Promise<void>;
}

export class OmniCodeActionProvider implements vscode.CodeActionProvider {
  static readonly providedCodeActionKinds = [vscode.CodeActionKind.QuickFix];

  provideCodeActions(
    document: vscode.TextDocument,
    _range: vscode.Range | vscode.Selection,
    context: vscode.CodeActionContext
  ): vscode.CodeAction[] {
    if (context.diagnostics.length === 0) {
      return [];
    }

    const fixAction = new vscode.CodeAction(
      'OmniCode AI: Explain & Fix Error',
      vscode.CodeActionKind.QuickFix
    );
    fixAction.command = {
      command: 'omnicode.debugSelection',
      title: 'OmniCode AI: Explain & Fix Error',
      arguments: [document.uri, context.diagnostics],
    };
    fixAction.diagnostics = [...context.diagnostics];
    fixAction.isPreferred = false;

    return [fixAction];
  }
}

export class DebuggerAssistant {
  constructor(private readonly chatTarget: ChatPromptTarget) {}

  async debugSelection(
    uriArg?: vscode.Uri,
    passedDiagnostics?: readonly vscode.Diagnostic[]
  ): Promise<void> {
    let editor = vscode.window.activeTextEditor;
    if (uriArg && (!editor || editor.document.uri.toString() !== uriArg.toString())) {
      const doc = await vscode.workspace.openTextDocument(uriArg);
      editor = await vscode.window.showTextDocument(doc);
    }

    const ctx = getEditorContext(editor);
    if (!ctx) {
      vscode.window.showInformationMessage(
        'OmniCode AI: Open a file to debug or explain.'
      );
      return;
    }

    const diagnostics =
      passedDiagnostics && passedDiagnostics.length > 0
        ? passedDiagnostics.map((d) => ({
            line: d.range.start.line + 1,
            column: d.range.start.character + 1,
            severity: 'Error' as const,
            code:
              typeof d.code === 'object' && d.code !== null
                ? String(d.code.value)
                : d.code !== undefined
                ? String(d.code)
                : undefined,
            source: d.source,
            message: d.message,
          }))
        : getDocumentDiagnostics(ctx.uri, true);

    const diagnosticsText = formatDiagnosticsForPrompt(
      diagnostics,
      ctx.relativePath
    );

    const systemPrompt = [
      'You are an expert debugging assistant.',
      'Analyze the code and diagnostics, explain the root cause concisely, and provide the corrected code in a single fenced code block so the user can apply it with one click.',
    ].join(' ');

    const userPrompt = [
      'Please debug and fix the following code:',
      diagnosticsText,
      formatEditorContextForPrompt(ctx),
    ].join('\n\n');

    await this.chatTarget.focusAndSendPrompt(userPrompt, systemPrompt);
  }
}
