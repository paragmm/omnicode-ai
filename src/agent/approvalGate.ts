import { TypedEventBus } from '../core/eventBus';

export class ApprovalGate {
  private readonly pending = new Map<string, (approved: boolean) => void>();

  constructor(private readonly eventBus: TypedEventBus) {}

  requestApproval(
    title: string,
    command: string,
    signal?: AbortSignal
  ): Promise<boolean> {
    if (signal?.aborted) {
      return Promise.resolve(false);
    }

    const id = `approval-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    return new Promise<boolean>((resolve) => {
      const cleanup = () => {
        this.pending.delete(id);
      };

      this.pending.set(id, (approved) => {
        cleanup();
        resolve(approved);
      });

      signal?.addEventListener(
        'abort',
        () => {
          if (this.pending.has(id)) {
            cleanup();
            resolve(false);
          }
        },
        { once: true }
      );

      this.eventBus.emitApprovalRequest({ id, title, command });
    });
  }

  resolveApproval(id: string, approved: boolean): void {
    const resolver = this.pending.get(id);
    if (resolver) {
      resolver(approved);
    }
  }
}
