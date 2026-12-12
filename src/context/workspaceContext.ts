import * as path from 'path';
import * as vscode from 'vscode';
import { formatDiagnosticsForPrompt, getDocumentDiagnostics } from './diagnosticsReader';
import { EditorContextSnapshot } from './editorContext';

const EXCLUDE_GLOB =
  '**/{node_modules,dist,out,build,target,.next,.venv,venv,vendor,__pycache__,.git,.vscode-test,coverage,.omnicode}/**';
const MAX_TREE_FILES = 40;
const MAX_REFERENCED_FILES = 3;
const MAX_FILE_CHARS = 2500;

export async function getWorkspaceFileTree(): Promise<string[]> {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return [];
  }

  const uris = await vscode.workspace.findFiles('**/*', EXCLUDE_GLOB, MAX_TREE_FILES);
  return uris
    .map((uri) => vscode.workspace.asRelativePath(uri, false))
    .sort((a, b) => a.localeCompare(b));
}

export function findMentionedAndImportedPaths(
  prompt: string,
  activeCtx?: EditorContextSnapshot
): string[] {
  const candidates = new Set<string>();

  // 1. @file mentions in prompt (e.g. @src/app.ts or @index.html)
  const mentionRegex = /@([a-zA-Z0-9_./-]+\.[a-zA-Z0-9]+)/g;
  let match: RegExpExecArray | null;
  while ((match = mentionRegex.exec(prompt)) !== null) {
    candidates.add(match[1]);
  }

  // 2. Relative imports / links in active file
  if (activeCtx) {
    const activeDir = path.posix.dirname(activeCtx.relativePath.replace(/\\/g, '/'));
    const importRegex =
      /(?:from\s+['"](\.[^'"]+)['"]|require\(\s*['"](\.[^'"]+)['"]\s*\)|(?:href|src)=['"]([^'":#?]+)['"])/g;

    while ((match = importRegex.exec(activeCtx.fullText)) !== null) {
      const rawRef = match[1] || match[2] || match[3];
      if (!rawRef) {
        continue;
      }
      const joined =
        activeDir === '.'
          ? rawRef.replace(/^\.\//, '')
          : path.posix.normalize(path.posix.join(activeDir, rawRef));
      candidates.add(joined);
    }
  }

  return Array.from(candidates).slice(0, MAX_REFERENCED_FILES);
}

async function resolveWorkspaceUri(
  root: vscode.Uri,
  relativePath: string
): Promise<vscode.Uri | undefined> {
  const extensions = ['', '.ts', '.tsx', '.js', '.jsx', '.json', '.css', '.html'];
  for (const ext of extensions) {
    const candidate = vscode.Uri.joinPath(root, `${relativePath}${ext}`);
    try {
      await vscode.workspace.fs.stat(candidate);
      return candidate;
    } catch {
      // Try next extension
    }
  }
  return undefined;
}

export async function getWorkspaceContextForPrompt(
  prompt: string,
  activeCtx?: EditorContextSnapshot
): Promise<string> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  if (!folder) {
    return '';
  }

  const sections: string[] = [];

  const tree = await getWorkspaceFileTree();
  if (tree.length > 0) {
    sections.push(`Workspace Files (${tree.length}):\n${tree.join('\n')}`);
  }

  const refs = findMentionedAndImportedPaths(prompt, activeCtx);
  for (const ref of refs) {
    const uri = await resolveWorkspaceUri(folder.uri, ref);
    if (!uri) {
      continue;
    }
    try {
      const bytes = await vscode.workspace.fs.readFile(uri);
      const raw = Buffer.from(bytes).toString('utf8');
      const content =
        raw.length > MAX_FILE_CHARS
          ? `${raw.slice(0, MAX_FILE_CHARS)}\n... [truncated]`
          : raw;
      const rel = vscode.workspace.asRelativePath(uri, false);
      const diags = getDocumentDiagnostics(uri, false);
      const diagNote =
        diags.length > 0 ? `\n${formatDiagnosticsForPrompt(diags, rel)}` : '';
      sections.push(`Included File: ${rel}\n\`\`\`\n${content}\n\`\`\`${diagNote}`);
    } catch {
      // Ignore unreadable files
    }
  }

  return sections.join('\n\n');
}
