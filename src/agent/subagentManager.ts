import { TypedEventBus } from '../core/eventBus';
import { LLMProvider } from '../providers/baseProvider';
import { AgentLoop, AgentMode } from './agentLoop';

export type SubagentRole = 'research' | 'reviewer' | 'tester';

const ROLE_PROMPTS: Record<SubagentRole, string> = {
  research:
    'You are a Research Subagent. Explore the codebase using read-only tools and return a concise, accurate summary with exact file paths and symbol names.',
  reviewer:
    'You are a Code Reviewer Subagent. Inspect recent code and diffs for bugs, edge cases, and security issues, and report clear findings.',
  tester:
    'You are a Test Engineer Subagent. Write or update unit tests and run the test suite to verify they pass.',
};

export class SubagentManager {
  constructor(
    private readonly agentLoop: AgentLoop,
    private readonly eventBus: TypedEventBus
  ) {}

  async runSubagent(options: {
    role: SubagentRole;
    task: string;
    provider: LLMProvider;
    model: string;
    workspaceRoot: string;
    signal?: AbortSignal;
  }): Promise<string> {
    const id = `subagent-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const mode: AgentMode = options.role === 'tester' ? 'fast' : 'ask';

    this.eventBus.emitSubagentStatus({
      id,
      role: options.role,
      task: options.task,
      status: 'working',
    });

    try {
      const result = await this.agentLoop.run({
        provider: options.provider,
        model: options.model,
        workspaceRoot: options.workspaceRoot,
        mode,
        maxIterations: 8,
        signal: options.signal,
        messages: [
          { role: 'system', content: ROLE_PROMPTS[options.role] },
          { role: 'user', content: options.task },
        ],
        onToken: () => {},
      });

      const summary = result.finalText || 'Completed.';
      this.eventBus.emitSubagentStatus({
        id,
        role: options.role,
        task: options.task,
        status: 'completed',
        summary: summary.slice(0, 400),
      });
      return summary;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.eventBus.emitSubagentStatus({
        id,
        role: options.role,
        task: options.task,
        status: 'failed',
        summary: msg,
      });
      throw err;
    }
  }
}
