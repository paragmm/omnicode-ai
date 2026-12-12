import * as vscode from 'vscode';

export interface EditorContextSnapshot {
  uri: vscode.Uri;
  relativePath: string;
  languageId: string;
  selectedText: string;
  surroundingCode: string;
  fullText: string;
  cursorLine: number;
  selection: vscode.Selection;
}

const CONTEXT_LINES_RADIUS = 50;

export function getEditorContext(
  editor: vscode.TextEditor | undefined = vscode.window.activeTextEditor
): EditorContextSnapshot | undefined {
  if (!editor) {
    return undefined;
  }

  const { document, selection } = editor;
  const relativePath = vscode.workspace.asRelativePath(document.uri, false);
  const selectedText = document.getText(selection);

  const startLine = Math.max(0, selection.start.line - CONTEXT_LINES_RADIUS);
  const endLine = Math.min(
    document.lineCount - 1,
    selection.end.line + CONTEXT_LINES_RADIUS
  );

  const range = new vscode.Range(
    new vscode.Position(startLine, 0),
    document.lineAt(endLine).range.end
  );
  const surroundingCode = document.getText(range);

  return {
    uri: document.uri,
    relativePath,
    languageId: document.languageId,
    selectedText,
    surroundingCode,
    fullText: document.getText(),
    cursorLine: selection.active.line + 1,
    selection,
  };
}

export function formatEditorContextForPrompt(ctx: EditorContextSnapshot): string {
  const parts: string[] = [
    `File: ${ctx.relativePath} (${ctx.languageId})`,
    `Cursor Line: ${ctx.cursorLine}`,
  ];

  if (ctx.selectedText.trim().length > 0) {
    parts.push(
      `Selected Code:\n\`\`\`${ctx.languageId}\n${ctx.selectedText}\n\`\`\``
    );
  }

  parts.push(
    `Surrounding Context:\n\`\`\`${ctx.languageId}\n${ctx.surroundingCode}\n\`\`\``
  );

  return parts.join('\n\n');
}
