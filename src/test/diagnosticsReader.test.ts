import { describe, expect, it, vi } from 'vitest';

vi.mock('vscode', () => ({
  DiagnosticSeverity: {
    Error: 0,
    Warning: 1,
    Information: 2,
    Hint: 3,
  },
  languages: {
    getDiagnostics: vi.fn(),
  },
}));

import * as vscode from 'vscode';
import {
  extractCodeString,
  formatDiagnosticsForPrompt,
  getDocumentDiagnostics,
  mapSeverity,
} from '../context/diagnosticsReader';

describe('diagnosticsReader', () => {
  it('maps VS Code DiagnosticSeverity values', () => {
    expect(mapSeverity(vscode.DiagnosticSeverity.Error)).toBe('Error');
    expect(mapSeverity(vscode.DiagnosticSeverity.Warning)).toBe('Warning');
    expect(mapSeverity(vscode.DiagnosticSeverity.Information)).toBe('Information');
    expect(mapSeverity(vscode.DiagnosticSeverity.Hint)).toBe('Hint');
  });

  it('extracts string, numeric, and object diagnostic codes', () => {
    expect(extractCodeString('TS2322')).toBe('TS2322');
    expect(extractCodeString(1005)).toBe('1005');
    expect(
      extractCodeString({ value: 'no-unused-vars', target: {} as vscode.Uri })
    ).toBe('no-unused-vars');
    expect(extractCodeString(undefined)).toBeUndefined();
  });

  it('filters errors by default and formats diagnostics for prompts', () => {
    vi.mocked(vscode.languages.getDiagnostics).mockReturnValue([
      {
        range: { start: { line: 9, character: 4 } },
        severity: vscode.DiagnosticSeverity.Error,
        code: 2322,
        source: 'ts',
        message: "Type 'string' is not assignable to type 'number'.",
      },
      {
        range: { start: { line: 1, character: 0 } },
        severity: vscode.DiagnosticSeverity.Warning,
        source: 'eslint',
        message: 'Unused import',
      },
    ] as unknown as vscode.Diagnostic[]);

    const errorsOnly = getDocumentDiagnostics({} as vscode.Uri, false);
    expect(errorsOnly).toHaveLength(1);
    expect(errorsOnly[0]).toEqual({
      line: 10,
      column: 5,
      severity: 'Error',
      code: '2322',
      source: 'ts',
      message: "Type 'string' is not assignable to type 'number'.",
    });

    const formatted = formatDiagnosticsForPrompt(errorsOnly, 'src/app.ts');
    expect(formatted).toContain('Diagnostics for src/app.ts:');
    expect(formatted).toContain('Line 10:5 (Error) [ts 2322]');
  });
});
