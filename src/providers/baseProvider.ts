export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface StreamCallbacks {
  onToken: (token: string) => void;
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
    signal?: AbortSignal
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
