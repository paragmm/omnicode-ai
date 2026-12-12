import { spawn } from 'child_process';
import { AgentTool, ToolContext } from '../toolRegistry';

const MAX_OUTPUT_CHARS = 8_000;

export class RunCommandTool implements AgentTool {
  readonly definition = {
    name: 'run_command',
    description:
      'Run a shell command in the workspace root (requires user approval).',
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

    ctx.eventBus.emitFocus({
      text: `Waiting for approval: ${command}`,
      active: true,
    });

    const approved = await ctx.approvalGate.requestApproval(
      'Run Terminal Command',
      command,
      ctx.signal
    );

    if (!approved) {
      ctx.eventBus.emitActionLog({
        verb: 'Terminal',
        file: command,
        detail: 'Denied by user',
        isError: true,
      });
      return 'Command execution was denied by the user.';
    }

    ctx.eventBus.emitFocus({
      text: `Running: ${command}`,
      active: true,
    });

    const startedAt = Date.now();
    return new Promise<string>((resolve) => {
      const child = spawn(command, {
        cwd: ctx.workspaceRoot,
        shell: true,
      });

      let output = '';
      const append = (chunk: Buffer) => {
        if (output.length < MAX_OUTPUT_CHARS) {
          output += chunk.toString('utf8');
        }
      };

      child.stdout?.on('data', append);
      child.stderr?.on('data', append);

      const onAbort = () => {
        child.kill();
      };
      ctx.signal?.addEventListener('abort', onAbort, { once: true });

      child.on('close', (code) => {
        ctx.signal?.removeEventListener('abort', onAbort);
        const durationSec = ((Date.now() - startedAt) / 1000).toFixed(1);
        const exitCode = code ?? -1;

        ctx.eventBus.emitActionLog({
          verb: 'Terminal',
          file: command,
          detail: `exit ${exitCode} (${durationSec}s)`,
          isError: exitCode !== 0,
        });

        const trimmed =
          output.length > MAX_OUTPUT_CHARS
            ? `${output.slice(0, MAX_OUTPUT_CHARS)}\n... [truncated]`
            : output;
        resolve(`Exit code: ${exitCode}\n${trimmed}`);
      });

      child.on('error', (err) => {
        ctx.signal?.removeEventListener('abort', onAbort);
        ctx.eventBus.emitActionLog({
          verb: 'Terminal',
          file: command,
          detail: err.message,
          isError: true,
        });
        resolve(`Command failed: ${err.message}`);
      });
    });
  }
}
