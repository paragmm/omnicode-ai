import * as vscode from 'vscode';

export class ExtensionLogger implements vscode.Disposable {
  private readonly channel: vscode.OutputChannel;

  constructor(name = 'OmniCode AI') {
    this.channel = vscode.window.createOutputChannel(name);
  }

  info(message: string): void {
    this.channel.appendLine(`[INFO ${new Date().toISOString()}] ${message}`);
  }

  error(message: string, err?: unknown): void {
    const detail = err instanceof Error ? `: ${err.stack ?? err.message}` : '';
    this.channel.appendLine(
      `[ERROR ${new Date().toISOString()}] ${message}${detail}`
    );
  }

  dispose(): void {
    this.channel.dispose();
  }
}
