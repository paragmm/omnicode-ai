import * as vscode from 'vscode';

export interface SymbolSummary {
  name: string;
  kind: string;
  startLine: number;
  endLine: number;
}

export interface LocationSummary {
  relativePath: string;
  line: number;
  column: number;
}

export async function getFileSymbols(
  uri: vscode.Uri
): Promise<SymbolSummary[]> {
  const symbols = await vscode.commands.executeCommand<
    vscode.DocumentSymbol[] | vscode.SymbolInformation[]
  >('vscode.executeDocumentSymbolProvider', uri);

  if (!symbols || symbols.length === 0) {
    return [];
  }

  const results: SymbolSummary[] = [];
  const flatten = (items: vscode.DocumentSymbol[], prefix = '') => {
    for (const s of items) {
      const fullName = prefix ? `${prefix}.${s.name}` : s.name;
      results.push({
        name: fullName,
        kind: vscode.SymbolKind[s.kind] ?? 'Symbol',
        startLine: s.range.start.line + 1,
        endLine: s.range.end.line + 1,
      });
      if (s.children && s.children.length > 0) {
        flatten(s.children, fullName);
      }
    }
  };

  const first = symbols[0] as vscode.DocumentSymbol;
  if ('range' in first && 'children' in first) {
    flatten(symbols as vscode.DocumentSymbol[]);
  } else {
    for (const s of symbols as vscode.SymbolInformation[]) {
      results.push({
        name: s.name,
        kind: vscode.SymbolKind[s.kind] ?? 'Symbol',
        startLine: s.location.range.start.line + 1,
        endLine: s.location.range.end.line + 1,
      });
    }
  }

  return results;
}

export async function findDefinition(
  uri: vscode.Uri,
  line: number,
  character: number
): Promise<LocationSummary[]> {
  const pos = new vscode.Position(Math.max(0, line - 1), Math.max(0, character));
  const locations = await vscode.commands.executeCommand<
    Array<vscode.Location | vscode.LocationLink>
  >('vscode.executeDefinitionProvider', uri, pos);

  return normalizeLocations(locations);
}

export async function findReferences(
  uri: vscode.Uri,
  line: number,
  character: number
): Promise<LocationSummary[]> {
  const pos = new vscode.Position(Math.max(0, line - 1), Math.max(0, character));
  const locations = await vscode.commands.executeCommand<vscode.Location[]>(
    'vscode.executeReferenceProvider',
    uri,
    pos
  );

  return normalizeLocations(locations);
}

function normalizeLocations(
  items: Array<vscode.Location | vscode.LocationLink> | undefined
): LocationSummary[] {
  if (!items || items.length === 0) {
    return [];
  }
  return items.slice(0, 25).map((item) => {
    const targetUri = 'targetUri' in item ? item.targetUri : item.uri;
    const targetRange = 'targetRange' in item ? item.targetRange : item.range;
    return {
      relativePath: vscode.workspace.asRelativePath(targetUri, false),
      line: targetRange.start.line + 1,
      column: targetRange.start.character + 1,
    };
  });
}
