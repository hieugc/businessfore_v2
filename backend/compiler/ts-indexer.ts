import { createRequire } from 'node:module';
import fsSync from 'node:fs';
import path from 'node:path';
import { toPascal, toSnake } from '../shared/hash.ts';
import type { BusinessManifest } from './contracts.ts';

interface TsApi {
  ScriptTarget: { ES2022: number };
  ScriptKind: { TS: number; TSX: number };
  ModuleKind: { ESNext: number };
  ModuleResolutionKind: { Bundler: number };
  JsxEmit: { ReactJSX: number };
  SyntaxKind: { DefaultKeyword: number };
  SymbolFlags: { Alias: number };
  createSourceFile(fileName: string, text: string, target: number, setParentNodes?: boolean, scriptKind?: number): TsSourceFile;
  createProgram(rootNames: string[], options: Record<string, unknown>, host: Record<string, unknown>): TsProgram;
  forEachChild(node: TsNode, cb: (child: TsNode) => void): void;
  isImportDeclaration(node: TsNode): node is TsImportDeclaration;
  isStringLiteral(node: TsNode): node is { text: string } & TsNode;
  isNamedImports(node: TsNode): node is { elements: Array<{ name: { text: string }; propertyName?: { text: string } }> } & TsNode;
  isNamespaceImport(node: TsNode): node is { name: { text: string } } & TsNode;
  isInterfaceDeclaration(node: TsNode): node is { name: { text: string } } & TsNode;
  isTypeAliasDeclaration(node: TsNode): node is { name: { text: string } } & TsNode;
  isFunctionDeclaration(node: TsNode): node is { name?: { text: string }; modifiers?: Array<{ kind: number }> } & TsNode;
  isClassDeclaration(node: TsNode): node is { name?: { text: string }; members: TsNode[] } & TsNode;
  isMethodDeclaration(node: TsNode): node is { name: TsNode } & TsNode;
  isVariableStatement(node: TsNode): node is { declarationList: { declarations: Array<{ name: TsNode } & TsNode> } } & TsNode;
  isIdentifier(node: TsNode): node is { text: string } & TsNode;
  isJsxElement(node: TsNode): boolean;
  isJsxSelfClosingElement(node: TsNode): node is { tagName: TsNode } & TsNode;
  isJsxOpeningElement(node: TsNode): node is { tagName: TsNode } & TsNode;
  isJsxFragment(node: TsNode): boolean;
  isCallExpression(node: TsNode): node is { expression: TsNode } & TsNode;
  isPropertyAccessExpression(node: TsNode): node is { expression: TsNode; name: { text: string } } & TsNode;
}

interface TsNode {
  getStart(sf?: TsSourceFile): number;
  getEnd(): number;
  getSourceFile?(): TsSourceFile;
}

interface TsSourceFile extends TsNode {
  fileName: string;
  getLineAndCharacterOfPosition(pos: number): { line: number; character: number };
}

interface TsSymbolObj {
  flags: number;
  valueDeclaration?: TsNode;
}

interface TsChecker {
  getSymbolAtLocation(node: TsNode): TsSymbolObj | undefined;
  getAliasedSymbol(symbol: TsSymbolObj): TsSymbolObj;
}

interface TsProgram {
  getTypeChecker(): TsChecker;
  getSourceFile(fileName: string): TsSourceFile | undefined;
}

function loadTypeScriptCompiler(): TsApi {
  const studioPkg = path.resolve(import.meta.dirname || process.cwd(), '..', '..', 'studio', 'package.json');
  const candidates = fsSync.existsSync(studioPkg) ? [studioPkg, import.meta.url] : [import.meta.url];
  for (const base of candidates) {
    try {
      const req = createRequire(base);
      const loaded = req('typescript') as Partial<TsApi>;
      if (loaded && typeof loaded.createProgram === 'function' && loaded.ScriptTarget) {
        return loaded as TsApi;
      }
    } catch {
      // try next resolution root
    }
  }
  throw new Error('TypeScript Compiler API (typescript >= 5.x) could not be resolved.');
}

const ts = loadTypeScriptCompiler();

export interface SourceSpan {
  startLine: number;
  startCol: number;
  endLine: number;
  endCol: number;
}

export interface TsSymbol {
  id: string;
  modulePath: string;
  exportName: string;
  kind: 'component' | 'interface' | 'type' | 'class' | 'method' | 'function' | 'const';
  span: SourceSpan;
  sha: string;
}

export interface TsSymbolEdge {
  from: string;
  to: string;
  kind: 'imports' | 'calls' | 'renders';
  importedName?: string;
  localAlias?: string;
  sha: string;
}

export interface ResourceSymbolMap {
  resourceId: string;
  kind: 'entity' | 'feature';
  componentId?: string;
  operationId?: string;
  refs: Array<{
    artifact: string;
    file: string;
    symbolId: string;
    span: SourceSpan;
    sha: string;
  }>;
}

export interface TsIndexResult {
  sha: string;
  symbols: TsSymbol[];
  edges: TsSymbolEdge[];
  diagnostics: string[];
}

interface TsImportDeclaration extends TsNode {
  moduleSpecifier: TsNode;
  importClause?: {
    name?: { text: string };
    namedBindings?: TsNode;
  };
}

function normalizeVirtualPath(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/^\.\//, '');
}

function resolveImportModule(fromModule: string, specifier: string, allFiles: Set<string>): string | null {
  if (!specifier.startsWith('.')) return null;
  const dir = path.posix.dirname(normalizeVirtualPath(fromModule));
  const base = path.posix.normalize(path.posix.join(dir, specifier));
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.mts`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
  ];
  for (const c of candidates) {
    if (allFiles.has(c)) return c;
  }
  return base;
}

function computeSpan(sf: TsSourceFile, node: TsNode): SourceSpan {
  const start = sf.getLineAndCharacterOfPosition(node.getStart(sf));
  const end = sf.getLineAndCharacterOfPosition(node.getEnd());
  return {
    startLine: start.line + 1,
    startCol: start.character + 1,
    endLine: end.line + 1,
    endCol: end.character + 1,
  };
}

function hasJsxReturnOrProp(node: TsNode): boolean {
  let found = false;
  const scan = (n: TsNode) => {
    if (found) return;
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n) || ts.isJsxFragment(n)) {
      found = true;
      return;
    }
    ts.forEachChild(n, scan);
  };
  scan(node);
  return found;
}

export function indexTypeScriptSources(
  files: Record<string, string>,
  revisionSha: string
): TsIndexResult {
  const normalizedFiles = new Map<string, string>();
  for (const [rawPath, content] of Object.entries(files)) {
    const norm = normalizeVirtualPath(rawPath);
    if (norm.endsWith('.ts') || norm.endsWith('.tsx')) {
      normalizedFiles.set(norm, content);
    }
  }

  const fileNames = [...normalizedFiles.keys()].sort((a, b) => a.localeCompare(b));
  const fileSet = new Set(fileNames);
  const compilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    noLib: true,
    skipLibCheck: true,
    allowJs: false,
  };

  const sourceFiles = new Map<string, TsSourceFile>();
  for (const fn of fileNames) {
    const kind = fn.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    sourceFiles.set(fn, ts.createSourceFile(fn, normalizedFiles.get(fn)!, ts.ScriptTarget.ES2022, true, kind));
  }

  const host = {
    getSourceFile: (fileName: string) => sourceFiles.get(normalizeVirtualPath(fileName)),
    getDefaultLibFileName: () => 'lib.d.ts',
    writeFile: () => {},
    getCurrentDirectory: () => '',
    getCanonicalFileName: (f: string) => normalizeVirtualPath(f),
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    fileExists: (fileName: string) => fileSet.has(normalizeVirtualPath(fileName)),
    readFile: (fileName: string) => normalizedFiles.get(normalizeVirtualPath(fileName)),
    resolveModuleNames: (moduleNames: string[], containingFile: string) =>
      moduleNames.map((spec) => {
        const resolved = resolveImportModule(containingFile, spec, fileSet);
        if (resolved && fileSet.has(resolved)) {
          return { resolvedFileName: resolved, isExternalLibraryImport: false };
        }
        return undefined;
      }),
  };

  const program = ts.createProgram(fileNames, compilerOptions, host);
  const checker = program.getTypeChecker();

  const symbols: TsSymbol[] = [];
  const edges: TsSymbolEdge[] = [];
  const seenSymbols = new Set<string>();
  const seenEdges = new Set<string>();

  const addSymbol = (
    modulePath: string,
    exportName: string,
    kind: TsSymbol['kind'],
    sf: TsSourceFile,
    node: TsNode
  ) => {
    const id = `${modulePath}#${exportName}`;
    if (seenSymbols.has(id)) return;
    seenSymbols.add(id);
    symbols.push({
      id,
      modulePath,
      exportName,
      kind,
      span: computeSpan(sf, node),
      sha: revisionSha,
    });
  };

  const addEdge = (edge: TsSymbolEdge) => {
    const key = `${edge.from}|${edge.to}|${edge.kind}|${edge.importedName ?? ''}|${edge.localAlias ?? ''}`;
    if (seenEdges.has(key)) return;
    seenEdges.add(key);
    edges.push(edge);
  };

  for (const fn of fileNames) {
    const sf = program.getSourceFile(fn);
    if (!sf) continue;

    // Local alias table for import resolution within module
    const localImports = new Map<string, { targetModule: string; targetExport: string }>();

    const visit = (node: TsNode, containerSymbolId: string) => {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const targetMod = resolveImportModule(fn, node.moduleSpecifier.text, fileSet);
        if (targetMod && node.importClause) {
          if (node.importClause.name) {
            const localName = node.importClause.name.text;
            localImports.set(localName, { targetModule: targetMod, targetExport: 'default' });
            addEdge({
              from: fn,
              to: `${targetMod}#default`,
              kind: 'imports',
              importedName: 'default',
              localAlias: localName,
              sha: revisionSha,
            });
          }
          const bindings = node.importClause.namedBindings;
          if (bindings && ts.isNamedImports(bindings)) {
            for (const spec of bindings.elements) {
              const imported = spec.propertyName ? spec.propertyName.text : spec.name.text;
              const local = spec.name.text;
              localImports.set(local, { targetModule: targetMod, targetExport: imported });
              addEdge({
                from: fn,
                to: `${targetMod}#${imported}`,
                kind: 'imports',
                importedName: imported,
                localAlias: local !== imported ? local : undefined,
                sha: revisionSha,
              });
            }
          } else if (bindings && ts.isNamespaceImport(bindings)) {
            const ns = bindings.name.text;
            localImports.set(ns, { targetModule: targetMod, targetExport: '*' });
            addEdge({
              from: fn,
              to: targetMod,
              kind: 'imports',
              importedName: '*',
              localAlias: ns,
              sha: revisionSha,
            });
          }
        }
      }

      if (ts.isInterfaceDeclaration(node)) {
        addSymbol(fn, node.name.text, 'interface', sf, node);
      } else if (ts.isTypeAliasDeclaration(node)) {
        addSymbol(fn, node.name.text, 'type', sf, node);
      } else if (ts.isFunctionDeclaration(node) && node.name) {
        const isComponent = /^[A-Z]/.test(node.name.text) && (fn.endsWith('.tsx') || hasJsxReturnOrProp(node));
        const symId = `${fn}#${node.name.text}`;
        addSymbol(fn, node.name.text, isComponent ? 'component' : 'function', sf, node);
        ts.forEachChild(node, (child) => visit(child, symId));
        return;
      } else if (ts.isFunctionDeclaration(node) && !node.name && node.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) {
        const symId = `${fn}#default`;
        addSymbol(fn, 'default', fn.endsWith('.tsx') ? 'component' : 'function', sf, node);
        ts.forEachChild(node, (child) => visit(child, symId));
        return;
      } else if (ts.isClassDeclaration(node) && node.name) {
        const className = node.name.text;
        addSymbol(fn, className, 'class', sf, node);
        for (const member of node.members) {
          if (ts.isMethodDeclaration(member) && ts.isIdentifier(member.name)) {
            const methodId = `${fn}#${className}.${member.name.text}`;
            addSymbol(fn, `${className}.${member.name.text}`, 'method', sf, member);
            ts.forEachChild(member, (child) => visit(child, methodId));
          }
        }
        return;
      } else if (ts.isVariableStatement(node)) {
        for (const decl of node.declarationList.declarations) {
          if (ts.isIdentifier(decl.name)) {
            addSymbol(fn, decl.name.text, 'const', sf, decl);
          }
        }
      } else if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        const tag = node.tagName;
        if (ts.isIdentifier(tag) && /^[A-Z]/.test(tag.text)) {
          const imp = localImports.get(tag.text);
          const sym = checker.getSymbolAtLocation(tag);
          const aliased = sym && (sym.flags & ts.SymbolFlags.Alias) ? checker.getAliasedSymbol(sym) : sym;
          const declSf = aliased?.valueDeclaration?.getSourceFile?.();
          const targetId = imp
            ? `${imp.targetModule}#${imp.targetExport}`
            : declSf
            ? `${normalizeVirtualPath(declSf.fileName)}#${tag.text}`
            : `${fn}#${tag.text}`;
          addEdge({
            from: containerSymbolId,
            to: targetId,
            kind: 'renders',
            sha: revisionSha,
          });
        }
      } else if (ts.isCallExpression(node)) {
        if (ts.isIdentifier(node.expression)) {
          const calleeName = node.expression.text;
          const imp = localImports.get(calleeName);
          if (imp) {
            addEdge({
              from: containerSymbolId,
              to: `${imp.targetModule}#${imp.targetExport}`,
              kind: 'calls',
              sha: revisionSha,
            });
          }
        } else if (ts.isPropertyAccessExpression(node.expression) && ts.isIdentifier(node.expression.expression)) {
          const obj = node.expression.expression.text;
          const prop = node.expression.name.text;
          const imp = localImports.get(obj);
          if (imp) {
            addEdge({
              from: containerSymbolId,
              to: `${imp.targetModule}#${prop}`,
              kind: 'calls',
              sha: revisionSha,
            });
          }
        }
      }

      ts.forEachChild(node, (child) => visit(child, containerSymbolId));
    };

    visit(sf, fn);
  }

  return {
    sha: revisionSha,
    symbols: symbols.sort((a, b) => a.id.localeCompare(b.id)),
    edges,
    diagnostics: [],
  };
}

export function mapResourcesToSymbols(
  manifest: BusinessManifest,
  indexResult: TsIndexResult,
  revisionSha: string
): ResourceSymbolMap[] {
  const prefix = toPascal(manifest.project);
  const byExport = new Map<string, TsSymbol[]>();
  for (const sym of indexResult.symbols) {
    const arr = byExport.get(sym.exportName) ?? [];
    arr.push(sym);
    byExport.set(sym.exportName, arr);
  }

  const pickSymbol = (exportName: string, fileHint?: string): TsSymbol | undefined => {
    const candidates = byExport.get(exportName) ?? [];
    if (fileHint) {
      const matched = candidates.find((c) => c.modulePath.includes(fileHint));
      if (matched) return matched;
    }
    return candidates[0];
  };

  const toArtifactKind = (filePath: string): string => {
    if (filePath.endsWith('.generated.ts')) return 'ts-models';
    if (filePath.endsWith('.client.ts')) return 'ts-client';
    if (filePath.endsWith('.resources.ts')) return 'refine';
    return 'react-pages';
  };

  const maps: ResourceSymbolMap[] = [];

  for (const ent of manifest.entities) {
    const refs: ResourceSymbolMap['refs'] = [];
    const modelSym = pickSymbol(`${prefix}${ent.name}`, '.generated.ts');
    if (modelSym) {
      refs.push({
        artifact: toArtifactKind(modelSym.modulePath),
        file: modelSym.modulePath,
        symbolId: modelSym.id,
        span: modelSym.span,
        sha: revisionSha,
      });
    }
    for (const suffix of ['ListPage', 'DetailPage', 'CreateForm', 'EditForm']) {
      const compSym = pickSymbol(`${ent.name}${suffix}`, '.pages.tsx');
      if (compSym) {
        refs.push({
          artifact: 'react-pages',
          file: compSym.modulePath,
          symbolId: compSym.id,
          span: compSym.span,
          sha: revisionSha,
        });
      }
    }
    maps.push({
      resourceId: toSnake(ent.name),
      kind: 'entity',
      componentId: pickSymbol(`${ent.name}ListPage`, '.pages.tsx')?.id,
      refs,
    });
  }

  for (const feat of manifest.features ?? []) {
    const methodName = feat.name.charAt(0).toLowerCase() + feat.name.slice(1);
    const clientMethodSym = pickSymbol(`${prefix}ApiClient.${methodName}`, '.client.ts');
    const refs: ResourceSymbolMap['refs'] = [];
    if (clientMethodSym) {
      refs.push({
        artifact: 'ts-client',
        file: clientMethodSym.modulePath,
        symbolId: clientMethodSym.id,
        span: clientMethodSym.span,
        sha: revisionSha,
      });
    }
    if (feat.entityId) {
      const compSym = pickSymbol(`${feat.entityId}ListPage`, '.pages.tsx');
      if (compSym) {
        refs.push({
          artifact: 'react-pages',
          file: compSym.modulePath,
          symbolId: compSym.id,
          span: compSym.span,
          sha: revisionSha,
        });
      }
    }
    maps.push({
      resourceId: feat.id,
      kind: 'feature',
      operationId: feat.api?.operationId || feat.name,
      componentId: clientMethodSym?.id,
      refs,
    });
  }

  return maps;
}
