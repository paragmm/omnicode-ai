import { ArtifactManager } from '../artifacts/artifactManager';
import { TypedEventBus } from '../core/eventBus';
import { ChangeStagingManager } from '../features/changeStagingManager';
import { ToolCall, ToolDefinition, ToolResult } from '../providers/baseProvider';
import { ApprovalGate } from './approvalGate';

export interface ToolContext {
  workspaceRoot: string;
  eventBus: TypedEventBus;
  approvalGate: ApprovalGate;
  sessionId?: string;
  artifactManager?: ArtifactManager;
  stagingManager?: ChangeStagingManager;
  signal?: AbortSignal;
}

export interface AgentTool {
  readonly definition: ToolDefinition;
  execute(args: Record<string, unknown>, ctx: ToolContext): Promise<string>;
}

export class ToolRegistry {
  private readonly tools = new Map<string, AgentTool>();

  register(tool: AgentTool): void {
    this.tools.set(tool.definition.name, tool);
  }

  getDefinitions(allowedNames?: ReadonlySet<string>): ToolDefinition[] {
    const all = Array.from(this.tools.values()).map((t) => t.definition);
    if (!allowedNames) {
      return all;
    }
    return all.filter((d) => allowedNames.has(d.name));
  }

  async execute(toolCall: ToolCall, ctx: ToolContext): Promise<ToolResult> {
    const tool = this.tools.get(toolCall.name);
    if (!tool) {
      return {
        toolCallId: toolCall.id,
        name: toolCall.name,
        output: `Unknown tool: ${toolCall.name}`,
        isError: true,
      };
    }

    const startedAt = Date.now();
    const summary = formatToolSummary(toolCall);
    ctx.eventBus.emitToolStart({
      id: toolCall.id,
      name: toolCall.name,
      summary,
    });

    try {
      const output = await tool.execute(toolCall.arguments, ctx);
      ctx.eventBus.emitToolEnd({
        id: toolCall.id,
        name: toolCall.name,
        durationMs: Date.now() - startedAt,
        isError: false,
        outputPreview: output.slice(0, 300),
      });
      return {
        toolCallId: toolCall.id,
        name: toolCall.name,
        output,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      ctx.eventBus.emitToolEnd({
        id: toolCall.id,
        name: toolCall.name,
        durationMs: Date.now() - startedAt,
        isError: true,
        outputPreview: message,
      });
      return {
        toolCallId: toolCall.id,
        name: toolCall.name,
        output: `Error: ${message}`,
        isError: true,
      };
    }
  }
}

function formatToolSummary(toolCall: ToolCall): string {
  const args = toolCall.arguments;
  const target =
    (args.path as string) ||
    (args.query as string) ||
    (args.command as string) ||
    (args.url as string) ||
    '';
  return target ? `${toolCall.name}(${target})` : toolCall.name;
}
