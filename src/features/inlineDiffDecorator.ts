import * as vscode from 'vscode';

interface ActiveInlineEdit {
  uri: vscode.Uri;
  startLine: number;
  endLine: number;
  originalRange: vscode.Range;
  originalText: string;
}

export class InlineDiffDecorator
  implements vscode.CodeLensProvider, vscode.Disposable
{
  private readonly addedDecoration =
    vscode.window.createTextEditorDecorationType({
      backgroundColor: 'rgba(80, 200, 120, 0.18)',
      isWholeLine: true,
    });

  private readonly onDidChangeCodeLensesEmitter =
    new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this.onDidChangeCodeLensesEmitter.event;

  private activeEdit?: ActiveInlineEdit;

  setPendingEdit(
    editor: vscode.TextEditor,
    originalRange: vscode.Range,
    originalText: string,
    newEndLine: number
  ): void {
    this.activeEdit = {
      uri: editor.document.uri,
      startLine: originalRange.start.line,
      endLine: Math.max(originalRange.start.line, newEndLine),
      originalRange,
      originalText,
    };

    const highlightRange = new vscode.Range(
      new vscode.Position(this.activeEdit.startLine, 0),
      new vscode.Position(this.activeEdit.endLine, 0)
    );
    editor.setDecorations(this.addedDecoration, [highlightRange]);
    this.onDidChangeCodeLensesEmitter.fire();
  }

  getActiveEdit(): ActiveInlineEdit | undefined {
    return this.activeEdit;
  }

  clear(editor?: vscode.TextEditor): void {
    if (editor) {
      editor.setDecorations(this.addedDecoration, []);
    } else {
      for (const ed of vscode.window.visibleTextEditors) {
        ed.setDecorations(this.addedDecoration, []);
      }
    }
    this.activeEdit = undefined;
    this.onDidChangeCodeLensesEmitter.fire();
  }

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    if (
      !this.activeEdit ||
      this.activeEdit.uri.toString() !== document.uri.toString()
    ) {
      return [];
    }

    const range = new vscode.Range(
      this.activeEdit.startLine,
      0,
      this.activeEdit.startLine,
      0
    );

    return [
      new vscode.CodeLens(range, {
        title: '$(check) Accept Inline Edit',
        command: 'omnicode.acceptInlineEdit',
      }),
      new vscode.CodeLens(range, {
        title: '$(close) Discard',
        command: 'omnicode.rejectInlineEdit',
      }),
    ];
  }

  dispose(): void {
    this.addedDecoration.dispose();
    this.onDidChangeCodeLensesEmitter.dispose();
  }
}
