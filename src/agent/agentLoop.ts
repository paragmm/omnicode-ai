import { TypedEventBus } from '../core/eventBus';
import {
  ChatMessage,
  LLMProvider,
  ToolCall,
} from '../providers/baseProvider';
import { ApprovalGate } from './approvalGate';
import { ToolContext, ToolRegistry } from './toolRegistry';

export interface AgentRunOptions {
  provider: LLMProvider;
  model: string;
  messages: ChatMessage[];
  workspaceRoot: string;
  signal?: AbortSignal;
  maxIterations?: number;
  onToken: (token: string) => void;
}

export interface AgentRunResult {
  finalText: string;
  iterations: number;
  toolCallsExecuted: number;
}

export class AgentLoop {
  constructor(
    private readonly registry: ToolRegistry,
    private readonly eventBus: TypedEventBus,
    private readonly approvalGate: ApprovalGate
  ) {}

  async run(options: AgentRunOptions): Promise<AgentRunResult> {
    const maxIterations = options.maxIterations ?? 15;
    const workingMessages: ChatMessage[] = [...options.messages];
    const toolDefs = this.registry.getDefinitions();
    const toolCtx: ToolContext = {
      workspaceRoot: options.workspaceRoot,
      eventBus: this.eventBus,
      approvalGate: this.approvalGate,
      signal: options.signal,
    };

    let finalText = '';
    let iterations = 0;
    let toolCallsExecuted = 0;

    try {
      while (iterations < maxIterations) {
        if (options.signal?.aborted) {
          break;
        }
        iterations += 1;
        this.eventBus.emitFocus({
          text: iterations === 1 ? 'Thinking...' : `Reasoning (step ${iterations})...`,
          active: true,
        });

        let turnText = '';
        let turnToolCalls: ToolCall[] = [];

        await new Promise<void>((resolve, reject) => {
          options.provider
            .streamChat(
              workingMessages,
              options.model,
              {
                onToken: (token) => {
                  turnText += token;
                  options.onToken(token);
                },
                onToolCalls: (calls) => {
                  turnToolCalls = calls;
                },
                onComplete: () => resolve(),
                onError: (err) => reject(err),
              },
              options.signal,
              toolDefs
            )
            .catch(reject);
        });

        if (turnToolCalls.length === 0 || options.signal?.aborted) {
          finalText = turnText;
          break;
        }

        workingMessages.push({
          role: 'assistant',
          content: turnText,
          toolCalls: turnToolCalls,
        });

        for (const tc of turnToolCalls) {
          if (options.signal?.aborted) {
            break;
          }
          toolCallsExecuted += 1;
          this.eventBus.emitFocus({
            text: `Running ${tc.name}...`,
            active: true,
          });
          const result = await this.registry.execute(tc, toolCtx);
          workingMessages.push({
            role: 'tool',
            content: result.output,
            toolCallId: result.toolCallId,
            toolName: result.name,
          });
        }
      }
    } finally {
      this.eventBus.emitFocus({ text: '', active: false });
    }

    return {
      finalText,
      iterations,
      toolCallsExecuted,
    };
  }
}
