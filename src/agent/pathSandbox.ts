import * as path from 'path';

export class PathSandboxError extends Error {
  constructor(requestedPath: string) {
    super(
      `Access denied: "${requestedPath}" resolves outside the workspace root.`
    );
    this.name = 'PathSandboxError';
  }
}

/**
 * Resolves a workspace-relative path and guarantees it stays within workspaceRoot.
 */
export function resolveSafeWorkspacePath(
  workspaceRoot: string,
  relativePath: string
): string {
  const normalizedRoot = path.resolve(workspaceRoot);
  const cleaned = relativePath.replace(/^[/\\]+/, '');
  const resolved = path.resolve(normalizedRoot, cleaned);

  const relative = path.relative(normalizedRoot, resolved);
  if (
    relative.startsWith('..') ||
    path.isAbsolute(relative)
  ) {
    throw new PathSandboxError(relativePath);
  }

  return resolved;
}
