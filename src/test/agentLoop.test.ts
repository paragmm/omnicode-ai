import { describe, expect, it, vi } from 'vitest';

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
import { TypedEventBus } from '../core/eventBus';
import { ChatMessage, LLMProvider, StreamCallbacks } from '../providers/baseProvider';

describe('AgentLoop', () => {
  it('executes multi-turn tool calls and returns final answer', async () => {
    const bus = new TypedEventBus();
    const gate = new ApprovalGate(bus);
    const registry = new ToolRegistry();

    const echoTool: AgentTool = {
      definition: {
        name: 'echo_tool',
        description: 'Echoes input',
        parameters: {
          type: 'object',
          properties: { text: { type: 'string' } },
          required: ['text'],
        },
      },
      execute: async (args) => `ECHO:${String(args.text)}`,
    };
    registry.register(echoTool);

    let turn = 0;
    const mockProvider: LLMProvider = {
      id: 'mock',
      listModels: async () => ['mock-model'],
      streamChat: async (
        messages: ChatMessage[],
        _model: string,
        callbacks: StreamCallbacks
      ) => {
        turn += 1;
        if (turn === 1) {
          callbacks.onToolCalls?.([
            { id: 'tc-1', name: 'echo_tool', arguments: { text: 'hello' } },
          ]);
          callbacks.onComplete('');
        } else {
          const toolMsg = messages.find((m) => m.role === 'tool');
          expect(toolMsg?.content).toBe('ECHO:hello');
          callbacks.onToken('Final answer');
          callbacks.onComplete('Final answer');
        }
      },
    };

    const loop = new AgentLoop(registry, bus, gate);
    const tokens: string[] = [];
    const result = await loop.run({
      provider: mockProvider,
      model: 'mock-model',
      messages: [{ role: 'user', content: 'test' }],
      workspaceRoot: process.cwd(),
      onToken: (t) => tokens.push(t),
    });

    expect(result.iterations).toBe(2);
    expect(result.toolCallsExecuted).toBe(1);
    expect(result.finalText).toBe('Final answer');
    expect(tokens.join('')).toBe('Final answer');
  });
});
