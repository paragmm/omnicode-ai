import * as vscode from 'vscode';
import {
  formatEditorContextForPrompt,
  getEditorContext,
} from '../context/editorContext';
import { collectChat } from '../providers/baseProvider';
import { ProviderRouter } from '../providers/providerRouter';
import { stripMarkdownFences } from './codeGenerator';
import { InlineDiffDecorator } from './inlineDiffDecorator';

export class InlineEditController {
  constructor(
    private readonly router: ProviderRouter,
    private readonly decorator: InlineDiffDecorator
  ) {}

  async runInlineEdit(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    const ctx = getEditorContext(editor);
    if (!editor || !ctx) {
      vscode.window.showInformationMessage(
        'OmniCode AI: Open a file to use Inline Edit (Ctrl+I).'
      );
      return;
    }

    const instruction = await vscode.window.showInputBox({
      title: 'OmniCode AI: Inline Edit (Ctrl+I)',
      prompt:
        ctx.selectedText.trim().length > 0
          ? 'Describe how to edit the selected code'
          : 'Describe the code to insert at the cursor',
      placeHolder: 'e.g., Add error handling and return typed result',
      ignoreFocusOut: true,
    });

    if (!instruction) {
      return;
    }

    const targetRange = editor.selection.isEmpty
      ? editor.document.lineAt(editor.selection.active.line).range
      : new vscode.Range(editor.selection.start, editor.selection.end);
    const originalText = editor.document.getText(targetRange);

    const systemPrompt = [
      'You are an expert inline code editor.',
      'Return ONLY the replacement code without markdown fences or explanations.',
      'Preserve indentation and surrounding types.',
    ].join(' ');

    const userPrompt = [
      formatEditorContextForPrompt(ctx),
      `Target Code:\n\`\`\`${ctx.languageId}\n${originalText}\n\`\`\``,
      `Instruction: ${instruction}`,
    ].join('\n\n');

    const controller = new AbortController();
    try {
      const model = vscode.workspace
        .getConfiguration('omnicode')
        .get<string>('defaultModel', 'qwen2.5-coder:7b');

      const rawOutput = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: 'OmniCode AI: Applying inline edit...',
          cancellable: true,
        },
        async (_progress, token) => {
          token.onCancellationRequested(() => controller.abort());
          return collectChat(
            this.router.getProvider(),
            [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
            model,
            controller.signal
          );
        }
      );

      if (controller.signal.aborted || !rawOutput.trim()) {
        return;
      }

      const cleanCode = stripMarkdownFences(rawOutput);
      const newLineCount = cleanCode.split(/\r?\n/).length;

      await editor.edit((editBuilder) => {
        editBuilder.replace(targetRange, cleanCode);
      });

      const newEndLine = targetRange.start.line + Math.max(0, newLineCount - 1);
      this.decorator.setPendingEdit(
        editor,
        targetRange,
        originalText,
        newEndLine
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      vscode.window.showErrorMessage(`OmniCode AI: ${msg}`);
    }
  }

  acceptInlineEdit(): void {
    const active = this.decorator.getActiveEdit();
    if (!active) {
      return;
    }
    const editor = vscode.window.visibleTextEditors.find(
      (e) => e.document.uri.toString() === active.uri.toString()
    );
    this.decorator.clear(editor);
  }

  async rejectInlineEdit(): Promise<void> {
    const active = this.decorator.getActiveEdit();
    if (!active) {
      return;
    }
    const editor = vscode.window.visibleTextEditors.find(
      (e) => e.document.uri.toString() === active.uri.toString()
    );
    if (!editor) {
      this.decorator.clear();
      return;
    }

    const currentRange = new vscode.Range(
      new vscode.Position(active.startLine, 0),
      editor.document.lineAt(
        Math.min(active.endLine, editor.document.lineCount - 1)
      ).range.end
    );

    await editor.edit((editBuilder) => {
      editBuilder.replace(currentRange, active.originalText);
    });
    this.decorator.clear(editor);
  }
}
