import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, TYPE } from '@formatjs/icu-messageformat-parser';
import ts from 'typescript';

const root = fileURLToPath(new URL('../../', import.meta.url));
const locales = ['zh-CN', 'en-US'];
const catalogDir = join(root, 'src/shared/i18n/locales');
const registryPath = join(dirname(catalogDir), 'catalogs.ts');
const baselinePath = join(root, 'tools/i18n/legacy-copy.json');
const sourcePattern = /\.[cm]?[jt]sx?$/;
const testPattern = /(?:\.(?:test|spec)\.[^/]+|\/(?:__tests__|__fixtures__|__mocks__)\/)/;
const messageKeyPattern = /^[a-z][a-z0-9-]*(?:\.[a-zA-Z0-9-]+)+$/;
const errors = [];
const read = path => readFileSync(path, 'utf8');
const repoPath = path => relative(root, path).split(sep).join('/');

function scanIcu(locale, message) {
  const args = new Map();
  function visit(elements) {
    for (const node of elements) {
      if (node.type === TYPE.literal || node.type === TYPE.pound) continue;
      if (node.type === TYPE.tag) throw new Error('ICU tags require a component-aware formatter');
      const type = {
        [TYPE.argument]: 'value',
        [TYPE.number]: 'number',
        [TYPE.date]: 'date',
        [TYPE.time]: 'date',
        [TYPE.select]: 'selection',
        [TYPE.plural]: 'number',
      }[node.type];
      const previous = args.get(node.value);
      if (previous && previous !== 'value' && type !== 'value' && previous !== type) {
        throw new Error(`Argument ${node.value} has incompatible types ${previous} and ${type}`);
      }
      if (!previous || previous === 'value') args.set(node.value, type);
      if (node.type === TYPE.plural) {
        const categories = new Intl.PluralRules(locale, { type: node.pluralType }).resolvedOptions().pluralCategories;
        for (const category of Object.keys(node.options)) {
          if (!categories.includes(category) && !/^=-?\d+$/.test(category)) {
            throw new Error(`Plural category ${category} does not apply to ${locale}`);
          }
        }
      }
      if (node.type === TYPE.select || node.type === TYPE.plural) {
        for (const option of Object.values(node.options)) visit(option.value);
      }
    }
  }
  visit(parse(message, { requiresOtherClause: true }));
  return JSON.stringify([...args.entries()].sort(([left], [right]) => left < right ? -1 : left === right ? 0 : 1));
}

function readCatalog(locale, path, messages) {
  const name = repoPath(path);
  const domain = path.slice(path.lastIndexOf(sep) + 1, -5);
  try {
    const source = read(path);
    const json = JSON.parse(source);
    if (json === null || typeof json !== 'object' || Array.isArray(json)) throw new Error('Expected a flat JSON object');
    const object = ts.parseJsonText(name, source).statements[0].expression;
    for (const { name: keyNode } of object.properties) {
      const key = keyNode.text;
      if (messages.has(key)) {
        errors.push(`${name}: duplicate key ${key}`);
        continue;
      }
      const value = json[key];
      if (!messageKeyPattern.test(key) || !key.startsWith(`${domain}.`)) {
        errors.push(`${name}: invalid key ${key}; use the ${domain}. prefix`);
      }
      if (typeof value !== 'string' || !value.trim()) {
        errors.push(`${name}: ${key} must be a non-empty message`);
        continue;
      }
      try {
        messages.set(key, scanIcu(locale, value));
      } catch (error) {
        errors.push(`${name}: invalid ICU message ${key}: ${error.message}`);
      }
    }
  } catch (error) {
    errors.push(`${name}: ${error.message}`);
  }
}

function checkCatalogs() {
  const registry = ts.createSourceFile(registryPath, read(registryPath), ts.ScriptTarget.Latest, true);
  const registered = new Set(registry.statements
    .filter(node => ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier))
    .map(node => node.moduleSpecifier.text.replace(/^\.\//, '')));
  const catalogs = locales.map(locale => {
    const messages = new Map();
    const dir = join(catalogDir, locale);
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.json')) continue;
      const expected = `locales/${locale}/${file}`;
      if (!registered.delete(expected)) errors.push(`${repoPath(dir)}/${file}: not imported by catalogs.ts`);
      readCatalog(locale, join(dir, file), messages);
    }
    return messages;
  });
  for (const path of registered) errors.push(`catalogs.ts: unknown catalog ${path}`);
  const [primary, alternate] = catalogs;
  for (const [key, params] of primary) {
    if (!alternate.has(key)) errors.push(`en-US: missing ${key}`);
    else if (alternate.get(key) !== params) errors.push(`${key}: ICU arguments differ: ${params} vs. ${alternate.get(key)}`);
  }
  for (const key of alternate.keys()) if (!primary.has(key)) errors.push(`zh-CN: missing ${key}`);
  return primary;
}

function listFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });
}

const jsxAttributes = new Set(['aria-label', 'ariaLabel', 'title', 'placeholder', 'alt', 'label', 'description', 'emptyText']);
const visualProperties = new Set(['ariaLabel', 'placeholder', 'label', 'emptyText']);
const copyPattern = /\p{Letter}/u;

function texts(expression) {
  if (!expression) return [];
  if (ts.isStringLiteralLike(expression)) return [expression.text];
  if (ts.isJsxExpression(expression) || ts.isParenthesizedExpression(expression)) return texts(expression.expression);
  if (ts.isTemplateExpression(expression)) return [expression.head.text + expression.templateSpans.map(span => `{${span.literal.text}`).join('')];
  if (ts.isConditionalExpression(expression)) return [...texts(expression.whenTrue), ...texts(expression.whenFalse)];
  if (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return texts(expression.right);
  if (ts.isBinaryExpression(expression) && [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(expression.operatorToken.kind)) {
    return [...texts(expression.left), ...texts(expression.right)];
  }
  return [];
}

function scanFile(path, keys, baseline) {
  const filename = repoPath(path);
  const source = ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true);
  const found = {};
  function candidate(node, kind, values) {
    for (const value of values) {
      const normalized = value.trim().replace(/\s+/g, ' ');
      if (!copyPattern.test(normalized)) continue;
      const fingerprint = createHash('sha256').update(`${kind}: ${normalized}`).digest('hex').slice(0, 16);
      found[fingerprint] = (found[fingerprint] ?? 0) + 1;
      if (found[fingerprint] > (baseline[fingerprint] ?? 0)) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
        errors.push(`${filename}:${line + 1}: hardcoded ${kind}: ${normalized.slice(0, 90)}`);
      }
    }
  }
  function visit(node) {
    if (ts.isJsxText(node)) candidate(node, 'JSX text', [node.text]);
    if (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent)) candidate(node, 'JSX text', texts(node));
    if (ts.isJsxAttribute(node) && jsxAttributes.has(node.name.getText(source))) {
      candidate(node, node.name.getText(source), texts(node.initializer));
    }
    if (ts.isPropertyAssignment(node) && visualProperties.has(node.name.text)) {
      candidate(node, `property ${node.name.text}`, texts(node.initializer).filter(value => /\p{Script=Han}/u.test(value)));
    }
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(source);
      const first = node.arguments[0];
      if (/^(?:Toast|toast)\.(?:success|info|warning|warn|error)$/.test(callee)) {
        candidate(node, callee, texts(first));
      }
      if ((callee === 't' || callee.endsWith('.t')) && first && ts.isStringLiteralLike(first) &&
        messageKeyPattern.test(first.text) && !keys.has(first.text)) {
        const { line } = source.getLineAndCharacterOfPosition(first.getStart(source));
        errors.push(`${filename}:${line + 1}: unknown message key ${first.text}`);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return Object.fromEntries(Object.entries(found).sort());
}

const keys = checkCatalogs();
const pruneBaseline = process.argv.includes('--prune-baseline');
const baseline = JSON.parse(read(baselinePath));
const remaining = {};
for (const path of ['src', 'electron'].flatMap(dir => listFiles(join(root, dir))).sort()) {
  const filename = repoPath(path);
  if (!sourcePattern.test(filename) || testPattern.test(filename) || filename.endsWith('.d.ts')) continue;
  const found = scanFile(path, keys, baseline[filename] ?? {});
  if (Object.keys(found).length) remaining[filename] = found;
}
if (errors.length > 0) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  if (pruneBaseline) {
    const lines = Object.entries(remaining).map(([name, values]) => `  ${JSON.stringify(name)}: ${JSON.stringify(values)}`);
    writeFileSync(baselinePath, `{\n${lines.join(',\n')}\n}\n`);
  }
  console.log(`Validated ${keys.size} message keys in ${locales.length} locales and ${Object.keys(remaining).length} files with legacy copy.`);
}
