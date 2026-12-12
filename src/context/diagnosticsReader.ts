import * as vscode from 'vscode';

export interface DiagnosticSummary {
  line: number;
  column: number;
  severity: 'Error' | 'Warning' | 'Information' | 'Hint';
  code?: string;
  source?: string;
  message: string;
}

export function mapSeverity(
  severity: vscode.DiagnosticSeverity
): DiagnosticSummary['severity'] {
  switch (severity) {
    case vscode.DiagnosticSeverity.Error:
      return 'Error';
    case vscode.DiagnosticSeverity.Warning:
      return 'Warning';
    case vscode.DiagnosticSeverity.Information:
      return 'Information';
    case vscode.DiagnosticSeverity.Hint:
      return 'Hint';
  }
}

export function extractCodeString(
  code: vscode.Diagnostic['code']
): string | undefined {
  if (code === undefined) {
    return undefined;
  }
  if (typeof code === 'string' || typeof code === 'number') {
    return String(code);
  }
  return String(code.value);
}

export function getDocumentDiagnostics(
  uri: vscode.Uri,
  includeWarnings = false
): DiagnosticSummary[] {
  const raw = vscode.languages.getDiagnostics(uri);
  return raw
    .filter((d) =>
      includeWarnings
        ? d.severity === vscode.DiagnosticSeverity.Error ||
          d.severity === vscode.DiagnosticSeverity.Warning
        : d.severity === vscode.DiagnosticSeverity.Error
    )
    .map((d) => ({
      line: d.range.start.line + 1,
      column: d.range.start.character + 1,
      severity: mapSeverity(d.severity),
      code: extractCodeString(d.code),
      source: d.source,
      message: d.message,
    }));
}

export function formatDiagnosticsForPrompt(
  diagnostics: DiagnosticSummary[],
  filePath?: string
): string {
  if (diagnostics.length === 0) {
    return 'No compiler or linter diagnostics found.';
  }

  const header = filePath
    ? `Diagnostics for ${filePath}:`
    : 'Diagnostics:';

  const lines = diagnostics.map((d) => {
    const meta = [d.source, d.code].filter(Boolean).join(' ');
    const metaTag = meta ? ` [${meta}]` : '';
    return `- Line ${d.line}:${d.column} (${d.severity})${metaTag}: ${d.message}`;
  });

  return `${header}\n${lines.join('\n')}`;
}
