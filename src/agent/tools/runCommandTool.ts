import * as vscode from 'vscode';
import {
  runSafeCommand,
  TerminalApprovalPolicy,
} from '../terminalRunner';
import { AgentTool, ToolContext } from '../toolRegistry';

export class RunCommandTool implements AgentTool {
  readonly definition = {
    name: 'run_command',
    description:
      'Run a shell command in the workspace root (enforces terminal approval policy).',
    parameters: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          description: 'The shell command to execute.',
        },
      },
      required: ['command'],
    },
  };

  async execute(
    args: Record<string, unknown>,
    ctx: ToolContext
  ): Promise<string> {
    const command = String(args.command ?? '').trim();
    if (!command) {
      throw new Error('command is required.');
    }

    const policy =
      vscode.workspace
        ?.getConfiguration?.('omnicode')
        ?.get<TerminalApprovalPolicy>('terminalApproval', 'ask') ?? 'ask';

    return runSafeCommand({
      command,
      cwd: ctx.workspaceRoot,
      policy,
      approvalGate: ctx.approvalGate,
      eventBus: ctx.eventBus,
      signal: ctx.signal,
    });
  }
}
