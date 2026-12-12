import { AgentTool, ToolContext } from '../agent/toolRegistry';
import { McpManager, McpRemoteTool } from './mcpManager';

export class McpToolAdapter implements AgentTool {
  readonly definition: AgentTool['definition'];

  constructor(
    private readonly remote: McpRemoteTool,
    private readonly manager: McpManager
  ) {
    this.definition = {
      name: `mcp__${remote.serverName}__${remote.name}`,
      description: `[MCP:${remote.serverName}] ${remote.description}`,
      parameters: remote.inputSchema,
    };
  }

  async execute(
    args: Record<string, unknown>,
    ctx: ToolContext
  ): Promise<string> {
    const output = await this.manager.callTool(
      this.remote.serverName,
      this.remote.name,
      args
    );
    ctx.eventBus.emitActionLog({
      verb: 'Read',
      file: `${this.remote.serverName}/${this.remote.name}`,
      detail: 'MCP tool',
    });
    return output;
  }
}
