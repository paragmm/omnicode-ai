import { LLMProvider } from '../../providers/baseProvider';
import { SubagentManager, SubagentRole } from '../subagentManager';
import { AgentTool, ToolContext } from '../toolRegistry';

export class DelegateSubagentTool implements AgentTool {
  readonly definition = {
    name: 'delegate_subagent',
    description:
      'Delegate a focused task to an isolated subagent (research, reviewer, or tester) and get its summary.',
    parameters: {
      type: 'object',
      properties: {
        role: {
          type: 'string',
          enum: ['research', 'reviewer', 'tester'],
          description: 'Subagent specialization.',
        },
        task: {
          type: 'string',
          description: 'Clear task description for the subagent.',
        },
      },
      required: ['role', 'task'],
    },
  };

  constructor(
    private readonly subagentManager: SubagentManager,
    private readonly getProviderAndModel: () => {
      provider: LLMProvider;
      model: string;
    }
  ) {}

  async execute(
    args: Record<string, unknown>,
    ctx: ToolContext
  ): Promise<string> {
    const roleRaw = String(args.role ?? 'research');
    const role: SubagentRole =
      roleRaw === 'reviewer' || roleRaw === 'tester' ? roleRaw : 'research';
    const task = String(args.task ?? '').trim();
    if (!task) {
      throw new Error('task is required.');
    }

    const { provider, model } = this.getProviderAndModel();
    return this.subagentManager.runSubagent({
      role,
      task,
      provider,
      model,
      workspaceRoot: ctx.workspaceRoot,
      signal: ctx.signal,
    });
  }
}
