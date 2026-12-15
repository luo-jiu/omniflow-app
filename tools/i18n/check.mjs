import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse, TYPE } from '@formatjs/icu-messageformat-parser';
import ts from 'typescript';

const root = fileURLToPath(new URL('../../', import.meta.url));
const baselinePath = join(root, 'tools/i18n/legacy-copy.json');
const sourcePattern = /\.[cm]?[jt]sx?$/;
const testPattern = /(?:\.(?:test|spec)\.[^/]+|\/(?:__tests__|__fixtures__|__mocks__)\/)/;
const messageKeyPattern = /^[a-z][a-z0-9-]*(?:\.[a-zA-Z0-9-]+)+$/;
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

function readCatalog(locale, path, messages, errors) {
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

export function checkCatalogs(directory = join(root, 'src/shared/i18n')) {
  const errors = [];
  const locales = Object.keys(JSON.parse(read(join(directory, 'locale-names.json'))));
  const catalogDir = join(directory, 'locales');
  const registryPath = join(directory, 'catalogs.ts');
  const registry = ts.createSourceFile(registryPath, read(registryPath), ts.ScriptTarget.Latest, true);
  const registered = new Set(registry.statements
    .filter(node => ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly &&
      ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text.startsWith('./locales/'))
    .map(node => node.moduleSpecifier.text.slice(2)));
  const directories = new Set(readdirSync(catalogDir, { withFileTypes: true }).filter(item => item.isDirectory()).map(item => item.name));
  for (const name of directories) {
    if (!locales.includes(name)) errors.push(`locales/${name}: missing from locale-names.json`);
  }
  const catalogs = new Map();
  for (const locale of locales) {
    if (!directories.has(locale)) {
      errors.push(`${locale}: missing catalog directory`);
      continue;
    }
    const messages = new Map();
    const dir = join(catalogDir, locale);
    for (const file of readdirSync(dir)) {
      if (!file.endsWith('.json')) continue;
      const expected = `locales/${locale}/${file}`;
      if (!registered.delete(expected)) errors.push(`${repoPath(dir)}/${file}: not imported by catalogs.ts`);
      readCatalog(locale, join(dir, file), messages, errors);
    }
    catalogs.set(locale, messages);
  }
  for (const path of registered) errors.push(`catalogs.ts: unknown catalog ${path}`);
  const [sourceLocale, keys] = catalogs.entries().next().value ?? [undefined, new Map()];
  if (!keys.size) errors.push('No source messages registered');
  for (const [locale, alternate] of catalogs) {
    if (locale === sourceLocale) continue;
    for (const [key, params] of keys) {
      if (!alternate.has(key)) errors.push(`${locale}: missing ${key}`);
      else if (alternate.get(key) !== params) errors.push(`${locale}: ${key}: ICU arguments differ: ${params} vs. ${alternate.get(key)}`);
    }
    for (const key of alternate.keys()) if (!keys.has(key)) errors.push(`${locale}: extra ${key} compared to ${sourceLocale}`);
  }
  return { locales, keys, errors };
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

function scanFile(path, keys, baseline, errors) {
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

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { locales, keys, errors } = checkCatalogs();
  const baseline = JSON.parse(read(baselinePath));
  const remaining = {};
  for (const path of ['src', 'electron'].flatMap(dir => listFiles(join(root, dir))).sort()) {
    const filename = repoPath(path);
    if (!sourcePattern.test(filename) || testPattern.test(filename) || filename.endsWith('.d.ts')) continue;
    const found = scanFile(path, keys, baseline[filename] ?? {}, errors);
    if (Object.keys(found).length) remaining[filename] = found;
  }
  if (errors.length) {
    console.error(errors.join('\n'));
    process.exitCode = 1;
  } else {
    if (process.argv.includes('--prune-baseline')) {
      const lines = Object.entries(remaining).map(([name, values]) => `  ${JSON.stringify(name)}: ${JSON.stringify(values)}`);
      writeFileSync(baselinePath, `{\n${lines.join(',\n')}\n}\n`);
    }
    console.log(`Validated ${keys.size} message keys in ${locales.length} locales and ${Object.keys(remaining).length} files with legacy copy.`);
  }
}
