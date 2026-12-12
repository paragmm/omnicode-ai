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
  DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
  languages: { getDiagnostics: () => [] },
  Uri: { file: (p: string) => ({ fsPath: p }) },
  workspace: {},
  window: {},
}));

import { ApprovalGate } from '../agent/approvalGate';
import { PathSandboxError, resolveSafeWorkspacePath } from '../agent/pathSandbox';
import { ToolContext } from '../agent/toolRegistry';
import { EditFileTool } from '../agent/tools/editFileTool';
import { ReadFileTool } from '../agent/tools/readFileTool';
import { TypedEventBus } from '../core/eventBus';

describe('Agent Tools & Path Sandbox', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    for (const dir of tempDirs) {
      await fs.rm(dir, { recursive: true, force: true });
    }
    tempDirs.length = 0;
  });

  it('blocks path traversal outside workspace root', () => {
    const root = path.resolve('/tmp/workspace-test');
    expect(() => resolveSafeWorkspacePath(root, '../../etc/passwd')).toThrow(
      PathSandboxError
    );
    expect(resolveSafeWorkspacePath(root, 'src/index.ts')).toBe(
      path.join(root, 'src', 'index.ts')
    );
  });

  it('reads file with line numbers and edits exact target snippet', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'omnicode-test-'));
    tempDirs.push(root);
    await fs.writeFile(
      path.join(root, 'hello.ts'),
      'const a = 1;\nconst b = 2;\n',
      'utf8'
    );

    const bus = new TypedEventBus();
    const ctx: ToolContext = {
      workspaceRoot: root,
      eventBus: bus,
      approvalGate: new ApprovalGate(bus),
    };

    const readTool = new ReadFileTool();
    const readOut = await readTool.execute({ path: 'hello.ts' }, ctx);
    expect(readOut).toContain('1: const a = 1;');
    expect(readOut).toContain('2: const b = 2;');

    const editTool = new EditFileTool();
    const editOut = await editTool.execute(
      {
        path: 'hello.ts',
        target: 'const b = 2;',
        replacement: 'const b = 42;',
      },
      ctx
    );
    expect(editOut).toContain('Edited hello.ts');
    const updated = await fs.readFile(path.join(root, 'hello.ts'), 'utf8');
    expect(updated).toContain('const b = 42;');
  });
});
