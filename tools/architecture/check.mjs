import { readFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('../../', import.meta.url));
const config = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile);
if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, '\n'));
const { options, fileNames, errors: configErrors } = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
if (configErrors.length) throw new Error(configErrors.map(error => ts.flattenDiagnosticMessageText(error.messageText, '\n')).join('\n'));
const relative = filename => path.relative(root, filename).split(path.sep).join('/');
const testOrDeclaration = /\.(?:test|spec|d)\.[cm]?[jt]sx?$|\/(?:__tests__|__fixtures__|__mocks__)\//;

// 只跟踪值依赖。声明、类型查询和纯类型重导出不会进入另一进程的运行时代码。
function runtimeModule(node) {
  if (ts.isImportDeclaration(node)) {
    const clause = node.importClause;
    const named = clause?.namedBindings;
    if (clause?.isTypeOnly || (!clause?.name && named?.elements?.length && named.elements.every(item => item.isTypeOnly))) return;
    return node.moduleSpecifier;
  }
  if (ts.isExportDeclaration(node)) {
    const named = node.exportClause;
    if (node.isTypeOnly || (named?.elements?.length && named.elements.every(item => item.isTypeOnly))) return;
    return node.moduleSpecifier;
  }
  if (ts.isImportEqualsDeclaration(node) && !node.isTypeOnly && ts.isExternalModuleReference(node.moduleReference)) {
    return node.moduleReference.expression;
  }
  if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
    (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) return node.arguments[0];
}

const page = /^src\/(?:views|layouts|router)\//;
const systemPage = /^src\/features\/system-workspace\/views\//;
const ui = /^src\/components\/ui\//;
const rendererLayers = /^src\/(?:components|contexts|features|hooks|modules|service|shared)\//;
const rendererUI = /^src\/(?:components|contexts|hooks|views|layouts|router|features\/[^/]+\/(?:components|hooks|views))\/|^src\/.*\.tsx$/;
const react = /^(?:react|react-dom|react-router-dom)(?:\/|$)/;
const browserContracts = /^electron\/service\/embedded-browser\/(?:contracts\/|cat-catch-port\/|processing\/hls-media-selection\.ts$)/;

function layerViolation(file, specifier, target) {
  if (file.startsWith('src/service/') && react.test(specifier)) return 'Move React state and rendering to a component or hook';
  if (!target) return;
  // 系统工作区复用设置与个人资料页，和顶层 views 一样承担页面编排。
  if (rendererLayers.test(file) && page.test(target) && !(systemPage.test(file) && target.startsWith('src/views/'))) {
    return 'Do not import pages from lower layers';
  }
  if (ui.test(file) && /^src\/(?:features|modules|components\/business)\//.test(target)) return 'Keep shared UI independent of business features';
  if (/^src\/(service|shared)\//.test(file) && rendererUI.test(target) &&
    !(file.startsWith('src/shared/') && target.startsWith('src/shared/'))) return 'Keep renderer UI out of services and shared contracts';
  if (file.startsWith('src/shared/') && /^src\/(?:features|modules|service)\//.test(target)) return 'Keep business implementations out of shared contracts';
  if ((page.test(file) || systemPage.test(file) || ui.test(file)) && /^src\/service\/request\/(apiRequest|ipcRequest)\.ts$/.test(target)) {
    return 'Use a domain service for requests';
  }
  if (file.startsWith('src/') && target.startsWith('electron/') && !browserContracts.test(target)) return 'Use a named preload bridge or a shared contract';
}

export function checkArchitecture(sources) {
  const graph = new Map();
  const errors = [];
  let imports = 0;
  const host = {
    fileExists: file => sources.has(relative(file)),
    readFile: file => sources.get(relative(file)),
  };
  for (const [file, text] of sources) {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const edges = [];
    function visit(node) {
      const literal = runtimeModule(node);
      if (literal && ts.isStringLiteralLike(literal)) {
        const specifier = literal.text.split(/[?#]/, 1)[0];
        const line = source.getLineAndCharacterOfPosition(literal.getStart(source)).line + 1;
        const location = `${file}:${line} (${literal.text})`;
        const local = specifier.startsWith('.') || specifier.startsWith('@/') || specifier.startsWith('/');
        const sourcePath = specifier.startsWith('/') ? path.join(root, specifier) : specifier;
        const resolved = local && ts.resolveModuleName(sourcePath, path.join(root, file), options, host).resolvedModule;
        const target = resolved ? relative(resolved.resolvedFileName) : undefined;
        const violation = layerViolation(file, specifier, target);
        if (violation) errors.push(`${location}: ${violation}`);
        edges.push({ location, specifier, target });
        imports++;
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
    graph.set(file, edges);
  }

  // 两端都在复用纯数据模块。继续追踪重导出和间接引用，防止这些模块引入运行时依赖。
  function trace(start, forbidden, message) {
    const matches = typeof start === 'string' ? file => file.startsWith(start) : start;
    const reachable = new Set([...graph.keys()].filter(matches));
    for (const file of reachable) {
      for (const edge of graph.get(file)) {
        if (forbidden(edge)) errors.push(`${edge.location}: ${message}`);
        if (edge.target && graph.has(edge.target)) reachable.add(edge.target);
      }
    }
  }
  trace('src/', ({ specifier }) => isBuiltin(specifier) || /^electron(?:\/|$)/.test(specifier),
    'Renderer code cannot load Electron or Node built-ins');
  trace('electron/', ({ specifier, target }) => react.test(specifier) || (target && rendererUI.test(target)),
    'Electron code cannot load React or the renderer UI');
  trace('electron/service/embedded-browser/orchestration/', ({ target }) => target === 'electron/service/embeddedBrowserMainController.ts',
    'Browser orchestration cannot load embeddedBrowserMainController');
  trace('electron/service/agent/orchestration/', ({ target }) => target === 'electron/service/agent/agent-orchestrator.ts',
    'Agent orchestration cannot load agent-orchestrator');
  const tree = 'src/features/file-explorer/components/directory-tree/';
  trace(file => file.startsWith(tree) && file !== tree + 'index.tsx',
    ({ target }) => target === tree + 'index.tsx', 'Directory tree modules cannot load the DirectoryTree entry point');
  const detail = 'src/views/library/detail/';
  trace(file => file.startsWith('src/features/library-workspace/') || (file.startsWith(detail) && file !== detail + 'index.tsx'),
    ({ target }) => target === detail + 'index.tsx', 'Workspace modules cannot load the LibraryDetail entry point');
  return { files: graph.size, imports, errors };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const sources = new Map();
  for (const file of fileNames) {
    const name = relative(file);
    if (!testOrDeclaration.test(name)) sources.set(name, readFileSync(file, 'utf8'));
  }
  const report = checkArchitecture(sources);
  console.log(`Checked ${report.imports} runtime imports in ${report.files} production files.`);
  if (report.errors.length) {
    console.error(report.errors.join('\n'));
    process.exitCode = 1;
  }
}
