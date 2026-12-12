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
import { AgentTool, ToolRegistry } from '../agent/toolRegistry';
import { ArtifactManager } from '../artifacts/artifactManager';
import { TypedEventBus } from '../core/eventBus';
import { ChatMessage, LLMProvider, StreamCallbacks, ToolDefinition } from '../providers/baseProvider';

describe('ArtifactManager & AgentMode Filtering', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs) {
      await fs.rm(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  it('writes, reads, and lists artifacts per session', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'omnicode-art-'));
    tempDirs.push(root);

    const mgr = new ArtifactManager(root);
    await mgr.writeArtifact('session-1', 'implementation_plan.md', '# Plan\n- Step 1');
    await mgr.writeArtifact('session-1', 'task.md', '- [x] Done');

    const content = await mgr.readArtifact('session-1', 'implementation_plan.md');
    expect(content).toContain('# Plan');

    const list = await mgr.listArtifacts('session-1');
    expect(list.map((a) => a.name).sort()).toEqual([
      'implementation_plan.md',
      'task.md',
    ]);
  });

  it('restricts write tools in planning and ask modes', async () => {
    const bus = new TypedEventBus();
    const gate = new ApprovalGate(bus);
    const registry = new ToolRegistry();

    const makeDummy = (name: string): AgentTool => ({
      definition: { name, description: name, parameters: { type: 'object', properties: {} } },
      execute: async () => 'ok',
    });

    registry.register(makeDummy('read_file'));
    registry.register(makeDummy('write_file'));
    registry.register(makeDummy('write_artifact'));

    let capturedTools: ToolDefinition[] = [];
    const mockProvider: LLMProvider = {
      id: 'mock',
      listModels: async () => ['mock'],
      streamChat: async (
        _m: ChatMessage[],
        _model: string,
        cb: StreamCallbacks,
        _sig?: AbortSignal,
        tools?: ToolDefinition[]
      ) => {
        capturedTools = tools ?? [];
        cb.onComplete('ok');
      },
    };

    const loop = new AgentLoop(registry, bus, gate);

    await loop.run({
      provider: mockProvider,
      model: 'mock',
      messages: [{ role: 'user', content: 'plan' }],
      workspaceRoot: process.cwd(),
      mode: 'planning',
      onToken: () => {},
    });
    expect(capturedTools.map((t) => t.name).sort()).toEqual([
      'read_file',
      'write_artifact',
    ]);

    await loop.run({
      provider: mockProvider,
      model: 'mock',
      messages: [{ role: 'user', content: 'ask' }],
      workspaceRoot: process.cwd(),
      mode: 'ask',
      onToken: () => {},
    });
    expect(capturedTools.map((t) => t.name)).toEqual(['read_file']);
  });
});
