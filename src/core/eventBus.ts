import * as vscode from 'vscode';

export type ActionVerb =
  | 'Read'
  | 'Created'
  | 'Updated'
  | 'Checked'
  | 'Search'
  | 'Web Search'
  | 'Read URL'
  | 'Terminal';

export interface AgentFocusEvent {
  text: string;
  active: boolean;
}

export interface ToolStartEvent {
  id: string;
  name: string;
  summary: string;
}

export interface ToolEndEvent {
  id: string;
  name: string;
  durationMs: number;
  isError: boolean;
  outputPreview: string;
}

export interface ActionLogEvent {
  verb: ActionVerb;
  file: string;
  detail?: string;
  isError?: boolean;
}

export interface ApprovalRequestEvent {
  id: string;
  title: string;
  command: string;
}

export class TypedEventBus implements vscode.Disposable {
  private readonly onFocusEmitter = new vscode.EventEmitter<AgentFocusEvent>();
  private readonly onToolStartEmitter = new vscode.EventEmitter<ToolStartEvent>();
  private readonly onToolEndEmitter = new vscode.EventEmitter<ToolEndEvent>();
  private readonly onActionLogEmitter = new vscode.EventEmitter<ActionLogEvent>();
  private readonly onApprovalRequestEmitter =
    new vscode.EventEmitter<ApprovalRequestEvent>();

  readonly onFocus = this.onFocusEmitter.event;
  readonly onToolStart = this.onToolStartEmitter.event;
  readonly onToolEnd = this.onToolEndEmitter.event;
  readonly onActionLog = this.onActionLogEmitter.event;
  readonly onApprovalRequest = this.onApprovalRequestEmitter.event;

  emitFocus(event: AgentFocusEvent): void {
    this.onFocusEmitter.fire(event);
  }

  emitToolStart(event: ToolStartEvent): void {
    this.onToolStartEmitter.fire(event);
  }

  emitToolEnd(event: ToolEndEvent): void {
    this.onToolEndEmitter.fire(event);
  }

  emitActionLog(event: ActionLogEvent): void {
    this.onActionLogEmitter.fire(event);
  }

  emitApprovalRequest(event: ApprovalRequestEvent): void {
    this.onApprovalRequestEmitter.fire(event);
  }

  dispose(): void {
    this.onFocusEmitter.dispose();
    this.onToolStartEmitter.dispose();
    this.onToolEndEmitter.dispose();
    this.onActionLogEmitter.dispose();
    this.onApprovalRequestEmitter.dispose();
  }
}
