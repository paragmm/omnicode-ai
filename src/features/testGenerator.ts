import * as path from 'path';
import * as vscode from 'vscode';
import { getEditorContext } from '../context/editorContext';
import { collectChat } from '../providers/baseProvider';
import { ProviderRouter } from '../providers/providerRouter';
import { stripMarkdownFences } from './codeGenerator';

export type TestFramework =
  | 'vitest'
  | 'jest'
  | 'mocha'
  | 'pytest'
  | 'go-test'
  | 'junit'
  | 'unknown';

export async function detectTestFramework(
  workspaceFolder?: vscode.WorkspaceFolder
): Promise<TestFramework> {
  if (!workspaceFolder) {
    return 'unknown';
  }

  const root = workspaceFolder.uri;

  const pkgText = await readFileIfExists(vscode.Uri.joinPath(root, 'package.json'));
  if (pkgText) {
    try {
      const pkg = JSON.parse(pkgText) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const allDeps = {
        ...(pkg.dependencies ?? {}),
        ...(pkg.devDependencies ?? {}),
      };
      if ('vitest' in allDeps) {
        return 'vitest';
      }
      if ('jest' in allDeps || '@types/jest' in allDeps) {
        return 'jest';
      }
      if ('mocha' in allDeps) {
        return 'mocha';
      }
    } catch {
      // Ignore malformed package.json
    }
  }

  const pyproject = await readFileIfExists(
    vscode.Uri.joinPath(root, 'pyproject.toml')
  );
  const requirements = await readFileIfExists(
    vscode.Uri.joinPath(root, 'requirements.txt')
  );
  if (
    (pyproject && pyproject.includes('pytest')) ||
    (requirements && requirements.includes('pytest'))
  ) {
    return 'pytest';
  }

  const goMod = await readFileIfExists(vscode.Uri.joinPath(root, 'go.mod'));
  if (goMod !== undefined) {
    return 'go-test';
  }

  const pomXml = await readFileIfExists(vscode.Uri.joinPath(root, 'pom.xml'));
  if (pomXml && pomXml.toLowerCase().includes('junit')) {
    return 'junit';
  }

  return 'unknown';
}

export function resolveTestFilePath(
  sourceFilePath: string,
  framework: TestFramework
): string {
  const parsed = path.parse(sourceFilePath);

  if (framework === 'pytest' || parsed.ext === '.py') {
    return path.join(parsed.dir, `test_${parsed.name}${parsed.ext || '.py'}`);
  }

  if (framework === 'go-test' || parsed.ext === '.go') {
    return path.join(parsed.dir, `${parsed.name}_test.go`);
  }

  if (framework === 'junit' || parsed.ext === '.java') {
    return path.join(parsed.dir, `${parsed.name}Test.java`);
  }

  return path.join(parsed.dir, `${parsed.name}.test${parsed.ext || '.ts'}`);
}

async function readFileIfExists(uri: vscode.Uri): Promise<string | undefined> {
  try {
    const bytes = await vscode.workspace.fs.readFile(uri);
    return Buffer.from(bytes).toString('utf8');
  } catch {
    return undefined;
  }
}

export class TestGenerator {
  constructor(private readonly router: ProviderRouter) {}

  async generateTests(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    const ctx = getEditorContext(editor);
    if (!editor || !ctx) {
      vscode.window.showInformationMessage(
        'OmniCode AI: Open a source file to generate unit tests.'
      );
      return;
    }

    const folder = vscode.workspace.getWorkspaceFolder(ctx.uri);
    const framework = await detectTestFramework(folder);
    const targetCode =
      ctx.selectedText.trim().length > 0 ? ctx.selectedText : ctx.fullText;

    const frameworkHint =
      framework === 'unknown'
        ? `the standard unit testing framework for ${ctx.languageId}`
        : framework;

    const systemPrompt = [
      'You are an expert test engineer.',
      `Generate a complete, runnable unit test suite using ${frameworkHint}.`,
      'Cover happy paths, edge cases, and error handling.',
      'Return ONLY the test file code without markdown fences or prose.',
    ].join(' ');

    const userPrompt = [
      `Source File: ${ctx.relativePath} (${ctx.languageId})`,
      `Detected Framework: ${frameworkHint}`,
      `Code to Test:\n\`\`\`${ctx.languageId}\n${targetCode}\n\`\`\``,
    ].join('\n\n');

    const controller = new AbortController();

    try {
      const model = vscode.workspace
        .getConfiguration('omnicode')
        .get<string>('defaultModel', 'qwen2.5-coder:7b');

      const rawOutput = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `OmniCode AI: Generating ${frameworkHint} tests...`,
          cancellable: true,
        },
        async (_progress, token) => {
          token.onCancellationRequested(() => controller.abort());
          return collectChat(
            this.router.getProvider(),
            [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
            model,
            controller.signal
          );
        }
      );

      if (controller.signal.aborted || !rawOutput.trim()) {
        return;
      }

      const testCode = stripMarkdownFences(rawOutput);
      const testPath = resolveTestFilePath(ctx.uri.fsPath, framework);
      const testUri = vscode.Uri.file(testPath);

      await vscode.workspace.fs.writeFile(
        testUri,
        Buffer.from(testCode + '\n', 'utf8')
      );

      const doc = await vscode.workspace.openTextDocument(testUri);
      await vscode.window.showTextDocument(doc, {
        viewColumn: vscode.ViewColumn.Beside,
        preserveFocus: false,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      vscode.window.showErrorMessage(`OmniCode AI: ${message}`);
    }
  }
}
