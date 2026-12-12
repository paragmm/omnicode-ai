import { StepItem } from '../../core/eventBus';
import { AgentTool, ToolContext } from '../toolRegistry';

export class UpdateStepsTool implements AgentTool {
  readonly definition = {
    name: 'update_steps',
    description:
      'Update the live task progress checklist shown to the user.',
    parameters: {
      type: 'object',
      properties: {
        steps: {
          type: 'array',
          description: 'Ordered list of steps with title and status.',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              status: {
                type: 'string',
                enum: ['pending', 'in_progress', 'done', 'failed'],
              },
            },
            required: ['title', 'status'],
          },
        },
      },
      required: ['steps'],
    },
  };

  async execute(
    args: Record<string, unknown>,
    ctx: ToolContext
  ): Promise<string> {
    const rawSteps = Array.isArray(args.steps) ? args.steps : [];
    const steps: StepItem[] = rawSteps
      .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
      .map((s) => ({
        title: String(s.title ?? 'Step'),
        status: normalizeStatus(s.status),
      }));

    ctx.eventBus.emitSteps({ steps });
    return `Updated task checklist (${steps.length} steps).`;
  }
}

export class WriteArtifactTool implements AgentTool {
  readonly definition = {
    name: 'write_artifact',
    description:
      'Create or update a session artifact (implementation_plan.md, task.md, or walkthrough.md).',
    parameters: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          enum: ['implementation_plan.md', 'task.md', 'walkthrough.md'],
          description: 'Artifact filename.',
        },
        content: {
          type: 'string',
          description: 'Markdown content of the artifact.',
        },
      },
      required: ['name', 'content'],
    },
  };

  async execute(
    args: Record<string, unknown>,
    ctx: ToolContext
  ): Promise<string> {
    if (!ctx.artifactManager) {
      throw new Error('ArtifactManager is not available.');
    }
    const name = String(args.name ?? 'implementation_plan.md');
    const content = String(args.content ?? '');
    const sessionId = ctx.sessionId ?? 'default';

    const info = await ctx.artifactManager.writeArtifact(
      sessionId,
      name,
      content
    );

    ctx.eventBus.emitActionLog({
      verb: 'Created',
      file: `.omnicode/artifacts/${info.name}`,
    });

    ctx.eventBus.emitArtifact({
      sessionId,
      name: info.name,
      filePath: info.filePath,
      requiresApproval: info.name === 'implementation_plan.md',
    });

    return `Saved artifact ${info.name} (${info.size} bytes).`;
  }
}

function normalizeStatus(status: unknown): StepItem['status'] {
  if (
    status === 'pending' ||
    status === 'in_progress' ||
    status === 'done' ||
    status === 'failed'
  ) {
    return status;
  }
  return 'pending';
}
