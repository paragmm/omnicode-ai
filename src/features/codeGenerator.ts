import * as vscode from 'vscode';
import {
  formatEditorContextForPrompt,
  getEditorContext,
} from '../context/editorContext';
import { collectChat } from '../providers/baseProvider';
import { ProviderRouter } from '../providers/providerRouter';

export const DIFF_SCHEME = 'omnicode-diff';

interface PendingDiff {
  targetUri: vscode.Uri;
  proposedContent: string;
}

export class DiffContentProvider implements vscode.TextDocumentContentProvider {
  private readonly onDidChangeEmitter = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.onDidChangeEmitter.event;
  private readonly pendingDiffs = new Map<string, PendingDiff>();

  setPendingDiff(
    proposedUri: vscode.Uri,
    targetUri: vscode.Uri,
    proposedContent: string
  ): void {
    this.pendingDiffs.set(proposedUri.toString(), {
      targetUri,
      proposedContent,
    });
    this.onDidChangeEmitter.fire(proposedUri);
  }

  getPendingDiff(proposedUri: vscode.Uri): PendingDiff | undefined {
    return this.pendingDiffs.get(proposedUri.toString());
  }

  getLatestPendingDiff(): { proposedUri: vscode.Uri; diff: PendingDiff } | undefined {
    let lastKey: string | undefined;
    let lastDiff: PendingDiff | undefined;
    for (const [key, diff] of this.pendingDiffs.entries()) {
      lastKey = key;
      lastDiff = diff;
    }
    if (!lastKey || !lastDiff) {
      return undefined;
    }
    return { proposedUri: vscode.Uri.parse(lastKey), diff: lastDiff };
  }

  deletePendingDiff(proposedUri: vscode.Uri): void {
    this.pendingDiffs.delete(proposedUri.toString());
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.pendingDiffs.get(uri.toString())?.proposedContent ?? '';
  }

  dispose(): void {
    this.onDidChangeEmitter.dispose();
    this.pendingDiffs.clear();
  }
}

export function stripMarkdownFences(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/^```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)\r?\n```$/);
  if (fenceMatch) {
    return fenceMatch[1];
  }
  const inlineFence = trimmed.match(/```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)```/);
  if (inlineFence) {
    return inlineFence[1].trimEnd();
  }
  return trimmed;
}

export class CodeGenerator {
  private diffCounter = 0;

  constructor(
    private readonly router: ProviderRouter,
    private readonly diffProvider: DiffContentProvider
  ) {}

  async generateCode(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    const ctx = getEditorContext(editor);
    if (!editor || !ctx) {
      vscode.window.showInformationMessage(
        'OmniCode AI: Open a file in the editor to generate code.'
      );
      return;
    }

    const instruction = await vscode.window.showInputBox({
      title: 'OmniCode AI: Generate Code',
      prompt:
        ctx.selectedText.trim().length > 0
          ? 'Describe how to transform or replace the selected code'
          : 'Describe the code to generate at the cursor',
      placeHolder: 'e.g., Add input validation and return a typed Result object',
      ignoreFocusOut: true,
    });

    if (!instruction) {
      return;
    }

    const systemPrompt = [
      'You are an expert software engineer.',
      'Return ONLY the clean replacement or generated code without markdown fences, explanations, or conversational filler.',
      'Match the indentation, style, and types of the surrounding code.',
    ].join(' ');

    const userPrompt = [
      formatEditorContextForPrompt(ctx),
      `Instruction: ${instruction}`,
    ].join('\n\n');

    const controller = new AbortController();

    try {
      const rawOutput = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: 'OmniCode AI: Generating code...',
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
            this.router.getProvider().id === 'ollama'
              ? vscode.workspace
                  .getConfiguration('omnicode')
                  .get<string>('defaultModel', 'qwen2.5-coder:7b')
              : vscode.workspace
                  .getConfiguration('omnicode')
                  .get<string>('defaultModel', 'gpt-4o'),
            controller.signal
          );
        }
      );

      if (controller.signal.aborted || !rawOutput.trim()) {
        return;
      }

      const cleanCode = stripMarkdownFences(rawOutput);
      await this.openDiffPreview(editor, cleanCode);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      vscode.window.showErrorMessage(`OmniCode AI: ${message}`);
    }
  }

  async openDiffPreview(
    editor: vscode.TextEditor,
    replacementCode: string
  ): Promise<void> {
    const document = editor.document;
    const selection = editor.selection;

    const startOffset = document.offsetAt(selection.start);
    const endOffset = document.offsetAt(selection.end);
    const originalText = document.getText();

    const proposedContent =
      originalText.slice(0, startOffset) +
      replacementCode +
      originalText.slice(endOffset);

    this.diffCounter += 1;
    const proposedUri = document.uri.with({
      scheme: DIFF_SCHEME,
      query: `diff=${this.diffCounter}`,
    });

    this.diffProvider.setPendingDiff(proposedUri, document.uri, proposedContent);

    await vscode.commands.executeCommand(
      'vscode.diff',
      document.uri,
      proposedUri,
      'OmniCode AI: Review Suggested Changes'
    );

    const action = await vscode.window.showInformationMessage(
      'Review suggested changes in the diff editor.',
      'Accept Changes',
      'Discard'
    );

    if (action === 'Accept Changes') {
      await this.acceptDiff(proposedUri);
    } else if (action === 'Discard') {
      await this.rejectDiff(proposedUri);
    }
  }

  async acceptDiff(uri?: vscode.Uri): Promise<void> {
    const target =
      uri && this.diffProvider.getPendingDiff(uri)
        ? { proposedUri: uri, diff: this.diffProvider.getPendingDiff(uri)! }
        : this.diffProvider.getLatestPendingDiff();

    if (!target) {
      vscode.window.showInformationMessage(
        'OmniCode AI: No pending diff changes to accept.'
      );
      return;
    }

    const doc = await vscode.workspace.openTextDocument(target.diff.targetUri);
    const fullRange = new vscode.Range(
      new vscode.Position(0, 0),
      doc.lineAt(Math.max(0, doc.lineCount - 1)).range.end
    );

    const edit = new vscode.WorkspaceEdit();
    edit.replace(target.diff.targetUri, fullRange, target.diff.proposedContent);
    await vscode.workspace.applyEdit(edit);

    this.diffProvider.deletePendingDiff(target.proposedUri);
    await this.closeDiffTab(target.proposedUri);
    vscode.window.showInformationMessage('OmniCode AI: Changes applied.');
  }

  async rejectDiff(uri?: vscode.Uri): Promise<void> {
    const target =
      uri && this.diffProvider.getPendingDiff(uri)
        ? { proposedUri: uri, diff: this.diffProvider.getPendingDiff(uri)! }
        : this.diffProvider.getLatestPendingDiff();

    if (!target) {
      return;
    }

    this.diffProvider.deletePendingDiff(target.proposedUri);
    await this.closeDiffTab(target.proposedUri);
  }

  private async closeDiffTab(proposedUri: vscode.Uri): Promise<void> {
    for (const group of vscode.window.tabGroups.all) {
      for (const tab of group.tabs) {
        if (
          tab.input instanceof vscode.TabInputTextDiff &&
          tab.input.modified.toString() === proposedUri.toString()
        ) {
          await vscode.window.tabGroups.close(tab);
          return;
        }
      }
    }
  }
}
