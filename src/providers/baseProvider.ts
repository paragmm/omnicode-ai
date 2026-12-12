export interface ToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface ToolResult {
  toolCallId: string;
  name: string;
  output: string;
  isError?: boolean;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCalls?: ToolCall[];
  toolCallId?: string;
  toolName?: string;
}

export interface StreamCallbacks {
  onToken: (token: string) => void;
  onToolCalls?: (toolCalls: ToolCall[]) => void;
  onComplete: (fullText: string) => void;
  onError: (err: Error) => void;
}

export interface LLMProvider {
  readonly id: string;
  listModels(): Promise<string[]>;
  streamChat(
    messages: ChatMessage[],
    model: string,
    callbacks: StreamCallbacks,
    signal?: AbortSignal,
    tools?: ToolDefinition[]
  ): Promise<void>;
}

/**
 * Helper to collect a full response from a streaming LLMProvider.
 */
export function collectChat(
  provider: LLMProvider,
  messages: ChatMessage[],
  model: string,
  signal?: AbortSignal,
  onToken?: (token: string) => void
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    provider
      .streamChat(
        messages,
        model,
        {
          onToken: (token) => onToken?.(token),
          onComplete: (fullText) => resolve(fullText),
          onError: (err) => reject(err),
        },
        signal
      )
      .catch(reject);
  });
}
