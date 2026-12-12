import * as fs from 'fs/promises';
import * as path from 'path';
import { TypedEventBus } from '../core/eventBus';

export interface StagedFileChange {
  relativePath: string;
  fullPath: string;
  status: 'created' | 'modified';
  originalContent?: string;
  addedLines: number;
  removedLines: number;
}

export class ChangeStagingManager {
  private readonly changes = new Map<string, StagedFileChange>();

  constructor(private readonly eventBus: TypedEventBus) {}

  recordChange(change: StagedFileChange): void {
    const existing = this.changes.get(change.relativePath);
    if (existing) {
      this.changes.set(change.relativePath, {
        ...change,
        status: existing.status,
        originalContent: existing.originalContent,
        addedLines: existing.addedLines + change.addedLines,
        removedLines: existing.removedLines + change.removedLines,
      });
    } else {
      this.changes.set(change.relativePath, change);
    }
    this.emitUpdate();
  }

  getChanges(): StagedFileChange[] {
    return Array.from(this.changes.values());
  }

  acceptAll(): void {
    this.changes.clear();
    this.emitUpdate();
  }

  async rejectAll(): Promise<number> {
    let reverted = 0;
    for (const change of this.changes.values()) {
      try {
        if (change.status === 'created') {
          await fs.rm(change.fullPath, { force: true });
        } else if (change.originalContent !== undefined) {
          await fs.mkdir(path.dirname(change.fullPath), { recursive: true });
          await fs.writeFile(change.fullPath, change.originalContent, 'utf8');
        }
        reverted += 1;
      } catch {
        // Ignore files that cannot be reverted
      }
    }
    this.changes.clear();
    this.emitUpdate();
    return reverted;
  }

  private emitUpdate(): void {
    this.eventBus.emitStagingUpdate({
      files: this.getChanges().map((c) => ({
        relativePath: c.relativePath,
        fullPath: c.fullPath,
        status: c.status,
        addedLines: c.addedLines,
        removedLines: c.removedLines,
      })),
    });
  }
}
