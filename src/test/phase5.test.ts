import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('vscode', () => ({
  EventEmitter: class {
    event = () => ({ dispose: () => {} });
    fire() {}
    dispose() {}
  },
}));

import { AgentLoop } from '../agent/agentLoop';
import { ApprovalGate } from '../agent/approvalGate';
import { SubagentManager } from '../agent/subagentManager';
import { ToolRegistry } from '../agent/toolRegistry';
import { TypedEventBus } from '../core/eventBus';
import { McpManager } from '../mcp/mcpManager';
import { McpToolAdapter } from '../mcp/mcpToolAdapter';
import { ChatMessage, LLMProvider, StreamCallbacks } from '../providers/baseProvider';

describe('Phase 5: MCP Adapter & SubagentManager', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs) {
      await fs.rm(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  it('loads .omnicode/mcp.json and adapts MCP tools into ToolRegistry', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'omnicode-mcp-'));
    tempDirs.push(root);
    await fs.mkdir(path.join(root, '.omnicode'), { recursive: true });
    await fs.writeFile(
      path.join(root, '.omnicode', 'mcp.json'),
      JSON.stringify({
        mcpServers: {
          demo: { command: 'node', args: ['-v'] },
        },
      }),
      'utf8'
    );

    const manager = new McpManager();
    const cfg = await manager.loadConfig(root);
    expect(cfg.mcpServers?.demo?.command).toBe('node');

    const callSpy = vi
      .spyOn(manager, 'callTool')
      .mockResolvedValue('mcp-ok');

    const bus = new TypedEventBus();
    const registry = new ToolRegistry();
    registry.register(
      new McpToolAdapter(
        {
          serverName: 'demo',
          name: 'ping',
          description: 'Ping server',
          inputSchema: { type: 'object', properties: {} },
        },
        manager
      )
    );

    const defs = registry.getDefinitions();
    expect(defs.map((d) => d.name)).toEqual(['mcp__demo__ping']);

    const res = await registry.execute(
      { id: '1', name: 'mcp__demo__ping', arguments: {} },
      {
        workspaceRoot: root,
        eventBus: bus,
        approvalGate: new ApprovalGate(bus),
      }
    );
    expect(res.output).toBe('mcp-ok');
    expect(callSpy).toHaveBeenCalledWith('demo', 'ping', {});
  });

  it('runs a research subagent in read-only mode', async () => {
    const bus = new TypedEventBus();
    const gate = new ApprovalGate(bus);
    const registry = new ToolRegistry();
    const loop = new AgentLoop(registry, bus, gate);
    const subagents = new SubagentManager(loop, bus);

    const mockProvider: LLMProvider = {
      id: 'mock',
      listModels: async () => ['mock'],
      streamChat: async (
        _m: ChatMessage[],
        _model: string,
        cb: StreamCallbacks
      ) => {
        cb.onToken('Found 3 matching files.');
        cb.onComplete('Found 3 matching files.');
      },
    };

    const summary = await subagents.runSubagent({
      role: 'research',
      task: 'Find auth handlers',
      provider: mockProvider,
      model: 'mock',
      workspaceRoot: process.cwd(),
    });

    expect(summary).toBe('Found 3 matching files.');
  });
});
