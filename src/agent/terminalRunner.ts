import { spawn } from 'child_process';
import { TypedEventBus } from '../core/eventBus';
import { ApprovalGate } from './approvalGate';

export type TerminalApprovalPolicy = 'ask' | 'safe-readonly' | 'auto';

const DESTRUCTIVE_PATTERNS = [
  /\brm\s+-rf\b/i,
  /\bdel\s+\/[sq]/i,
  /\brmdir\s+\/s/i,
  /\bformat\b/i,
  /\bmkfs\b/i,
  /\bshutdown\b/i,
  /\breboot\b/i,
  /\bdrop\s+(table|database|schema)\b/i,
];

const SAFE_READONLY_PREFIXES = [
  'ls',
  'dir',
  'pwd',
  'echo',
  'cat',
  'type',
  'git status',
  'git diff',
  'git log',
  'git branch',
  'node -v',
  'npm -v',
  'npm test',
  'npm run check-types',
  'npx vitest',
  'pytest',
];

const MAX_OUTPUT_CHARS = 8_000;

export function isDestructiveCommand(command: string): boolean {
  return DESTRUCTIVE_PATTERNS.some((re) => re.test(command));
}

export function isSafeReadOnlyCommand(command: string): boolean {
  const normalized = command.trim().toLowerCase();
  if (isDestructiveCommand(normalized)) {
    return false;
  }
  return SAFE_READONLY_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix} `)
  );
}

export function requiresApproval(
  command: string,
  policy: TerminalApprovalPolicy
): boolean {
  if (isDestructiveCommand(command)) {
    return true;
  }
  if (policy === 'auto') {
    return false;
  }
  if (policy === 'safe-readonly') {
    return !isSafeReadOnlyCommand(command);
  }
  return true;
}

export async function runSafeCommand(options: {
  command: string;
  cwd: string;
  policy: TerminalApprovalPolicy;
  approvalGate: ApprovalGate;
  eventBus: TypedEventBus;
  signal?: AbortSignal;
}): Promise<string> {
  const { command, cwd, policy, approvalGate, eventBus, signal } = options;

  if (requiresApproval(command, policy)) {
    eventBus.emitFocus({
      text: `Waiting for approval: ${command}`,
      active: true,
    });
    const approved = await approvalGate.requestApproval(
      isDestructiveCommand(command)
        ? '⚠️ Destructive Command — Approval Required'
        : 'Run Terminal Command',
      command,
      signal
    );
    if (!approved) {
      eventBus.emitActionLog({
        verb: 'Terminal',
        file: command,
        detail: 'Denied by user',
        isError: true,
      });
      return 'Command execution was denied by the user.';
    }
  }

  const termId = `term-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  eventBus.emitFocus({ text: `Running: ${command}`, active: true });
  eventBus.emitTerminalOutput({ id: termId, command, chunk: '', done: false });

  const startedAt = Date.now();
  return new Promise<string>((resolve) => {
    const child = spawn(command, { cwd, shell: true });
    let output = '';

    const append = (buf: Buffer) => {
      const text = buf.toString('utf8');
      if (output.length < MAX_OUTPUT_CHARS) {
        output += text;
      }
      eventBus.emitTerminalOutput({ id: termId, command, chunk: text, done: false });
    };

    child.stdout?.on('data', append);
    child.stderr?.on('data', append);

    const onAbort = () => {
      child.kill();
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      const exitCode = code ?? -1;
      const durationSec = ((Date.now() - startedAt) / 1000).toFixed(1);

      eventBus.emitTerminalOutput({
        id: termId,
        command,
        exitCode,
        done: true,
      });
      eventBus.emitActionLog({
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
      signal?.removeEventListener('abort', onAbort);
      eventBus.emitTerminalOutput({
        id: termId,
        command,
        chunk: err.message,
        exitCode: -1,
        done: true,
      });
      resolve(`Command failed: ${err.message}`);
    });
  });
}
