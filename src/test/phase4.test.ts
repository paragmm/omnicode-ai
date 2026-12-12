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

import {
  isDestructiveCommand,
  isSafeReadOnlyCommand,
  requiresApproval,
} from '../agent/terminalRunner';
import { TypedEventBus } from '../core/eventBus';
import { ChangeStagingManager } from '../features/changeStagingManager';

describe('Phase 4: Terminal Policy & ChangeStagingManager', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs) {
      await fs.rm(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  it('enforces destructive command blocklist and read-only policy', () => {
    expect(isDestructiveCommand('rm -rf /')).toBe(true);
    expect(isDestructiveCommand('git status')).toBe(false);
    expect(isSafeReadOnlyCommand('git status')).toBe(true);
    expect(isSafeReadOnlyCommand('npm install foo')).toBe(false);

    expect(requiresApproval('rm -rf /', 'auto')).toBe(true);
    expect(requiresApproval('git status', 'safe-readonly')).toBe(false);
    expect(requiresApproval('npm install foo', 'safe-readonly')).toBe(true);
    expect(requiresApproval('git status', 'ask')).toBe(true);
  });

  it('tracks staged changes and reverts modified/created files on rejectAll', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'omnicode-stage-'));
    tempDirs.push(root);

    const existingFile = path.join(root, 'a.ts');
    const createdFile = path.join(root, 'b.ts');
    await fs.writeFile(existingFile, 'const x = 1;\n', 'utf8');
    await fs.writeFile(existingFile, 'const x = 99;\n', 'utf8');
    await fs.writeFile(createdFile, 'export const b = 2;\n', 'utf8');

    const bus = new TypedEventBus();
    const mgr = new ChangeStagingManager(bus);

    mgr.recordChange({
      relativePath: 'a.ts',
      fullPath: existingFile,
      status: 'modified',
      originalContent: 'const x = 1;\n',
      addedLines: 1,
      removedLines: 1,
    });
    mgr.recordChange({
      relativePath: 'b.ts',
      fullPath: createdFile,
      status: 'created',
      addedLines: 1,
      removedLines: 0,
    });

    expect(mgr.getChanges()).toHaveLength(2);
    const reverted = await mgr.rejectAll();
    expect(reverted).toBe(2);
    expect(mgr.getChanges()).toHaveLength(0);

    expect(await fs.readFile(existingFile, 'utf8')).toBe('const x = 1;\n');
    await expect(fs.stat(createdFile)).rejects.toThrow();
  });
});
