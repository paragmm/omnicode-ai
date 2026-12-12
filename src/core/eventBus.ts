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
  items?: string[];
  isError?: boolean;
}

export interface ApprovalRequestEvent {
  id: string;
  title: string;
  command: string;
}

export interface StepItem {
  title: string;
  status: 'pending' | 'in_progress' | 'done' | 'failed';
}

export interface StepsUpdateEvent {
  steps: StepItem[];
}

export interface ArtifactEvent {
  sessionId: string;
  name: string;
  filePath: string;
  requiresApproval: boolean;
}

export interface StagedFileSummary {
  relativePath: string;
  fullPath: string;
  status: 'created' | 'modified';
  addedLines: number;
  removedLines: number;
}

export interface StagingUpdateEvent {
  files: StagedFileSummary[];
}

export interface TerminalOutputEvent {
  id: string;
  command: string;
  chunk?: string;
  exitCode?: number;
  done?: boolean;
}

export interface SubagentStatusEvent {
  id: string;
  role: string;
  task: string;
  status: 'working' | 'completed' | 'failed';
  summary?: string;
}

export interface McpStatusEvent {
  servers: number;
  tools: number;
}

export class TypedEventBus implements vscode.Disposable {
  private readonly onFocusEmitter = new vscode.EventEmitter<AgentFocusEvent>();
  private readonly onToolStartEmitter = new vscode.EventEmitter<ToolStartEvent>();
  private readonly onToolEndEmitter = new vscode.EventEmitter<ToolEndEvent>();
  private readonly onActionLogEmitter = new vscode.EventEmitter<ActionLogEvent>();
  private readonly onApprovalRequestEmitter =
    new vscode.EventEmitter<ApprovalRequestEvent>();
  private readonly onStepsEmitter = new vscode.EventEmitter<StepsUpdateEvent>();
  private readonly onArtifactEmitter = new vscode.EventEmitter<ArtifactEvent>();
  private readonly onStagingUpdateEmitter =
    new vscode.EventEmitter<StagingUpdateEvent>();
  private readonly onTerminalOutputEmitter =
    new vscode.EventEmitter<TerminalOutputEvent>();
  private readonly onSubagentStatusEmitter =
    new vscode.EventEmitter<SubagentStatusEvent>();
  private readonly onMcpStatusEmitter =
    new vscode.EventEmitter<McpStatusEvent>();

  readonly onFocus = this.onFocusEmitter.event;
  readonly onToolStart = this.onToolStartEmitter.event;
  readonly onToolEnd = this.onToolEndEmitter.event;
  readonly onActionLog = this.onActionLogEmitter.event;
  readonly onApprovalRequest = this.onApprovalRequestEmitter.event;
  readonly onSteps = this.onStepsEmitter.event;
  readonly onArtifact = this.onArtifactEmitter.event;
  readonly onStagingUpdate = this.onStagingUpdateEmitter.event;
  readonly onTerminalOutput = this.onTerminalOutputEmitter.event;
  readonly onSubagentStatus = this.onSubagentStatusEmitter.event;
  readonly onMcpStatus = this.onMcpStatusEmitter.event;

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

  emitSteps(event: StepsUpdateEvent): void {
    this.onStepsEmitter.fire(event);
  }

  emitArtifact(event: ArtifactEvent): void {
    this.onArtifactEmitter.fire(event);
  }

  emitStagingUpdate(event: StagingUpdateEvent): void {
    this.onStagingUpdateEmitter.fire(event);
  }

  emitTerminalOutput(event: TerminalOutputEvent): void {
    this.onTerminalOutputEmitter.fire(event);
  }

  emitSubagentStatus(event: SubagentStatusEvent): void {
    this.onSubagentStatusEmitter.fire(event);
  }

  emitMcpStatus(event: McpStatusEvent): void {
    this.onMcpStatusEmitter.fire(event);
  }

  dispose(): void {
    this.onFocusEmitter.dispose();
    this.onToolStartEmitter.dispose();
    this.onToolEndEmitter.dispose();
    this.onActionLogEmitter.dispose();
    this.onApprovalRequestEmitter.dispose();
    this.onStepsEmitter.dispose();
    this.onArtifactEmitter.dispose();
    this.onStagingUpdateEmitter.dispose();
    this.onTerminalOutputEmitter.dispose();
    this.onSubagentStatusEmitter.dispose();
    this.onMcpStatusEmitter.dispose();
  }
}
