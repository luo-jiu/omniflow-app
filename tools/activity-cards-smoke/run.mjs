/* eslint-env node */
// node tools/activity-cards-smoke/run.mjs [baseline-commit | --layouts]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { validate } from './validate.mjs';
import { assertNodeSupervisor, runFixture } from '../computer-use/safe-fixture-launcher.mjs';

assertNodeSupervisor();
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const output = join(homedir(), '.cache/omniflow-dev/validation/omniflow-app/archive-personal-reopen');
const layoutsOnly = process.argv[2] === '--layouts';
const baseline = (layoutsOnly ? undefined : process.argv[2]) ?? 'd152c548';
assert.match(baseline, /^[a-f0-9]{7,40}$/);
await mkdir(output, { recursive: true });
for (const revision of (layoutsOnly ? ['after'] : ['before', 'after'])) {
  // Only compare the archive renderer. Both builds use the same dependencies,
  // theme, fixture data, thumbnails and browser runtime.
  await build({
    absWorkingDir: root,
    entryPoints: [join(here, 'renderer.jsx')], outfile: join(output, revision + '.js'),
    loader: { ".webp": "dataurl", ".svg": "dataurl" }, bundle: true, minify: true, jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}', BEFORE: JSON.stringify(revision === 'before') },
    plugins: [{
      name: 'archive-fixture',
      setup(builder) {
        builder.onResolve({ filter: /\/floating-video\.service$/ }, () => ({ path: join(here, 'dependencies.js') }));
        builder.onResolve({ filter: /^(?:@\/.*\/(?:tag\.api|file\.api|gallery-thumbnail\.api|ipcRequest|useFileViewer|session|auth|api|useLibraryDownload|useNodePropertiesOverlay|useViewerFileLabelBadges|useFileLabelMenuItems|node-deletion|useArchiveTrashConfirmation|runtimeLogger|localize-api-error|useArchiveCardRename|file-content-events|file-node-icon|video-subtitle-sources|file-label-results\.api|video-duration-observations|personal-activity))$/ },
          () => ({ path: join(here, 'dependencies.js') }));
        if (revision === 'before') {
          builder.onLoad({ filter: /\/(?:asmr-archive-viewer\/(?:index\.tsx|style\.ts)|archive-list-layout-styles\.ts|archive\.json)$/ },
            ({ path }) => ({
              contents: execFileSync('git', ['show', baseline + ':' + relative(root, path)], { cwd: root, encoding: 'utf8' }),
              loader: path.endsWith('tsx') ? 'tsx' : path.endsWith('json') ? 'json' : 'ts',
            }));
        }
      },
    }],
  });
  await writeFile(join(output, revision + '.html'), `<!doctype html><html lang="zh-CN"><meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src blob: data:">
    <link rel="stylesheet" href="${revision}.css">
    <style>*{box-sizing:border-box} body{margin:0;background:var(--app-bg);font:14px -apple-system,sans-serif}
      #root{height:100vh} #toolbar{position:fixed;top:0;right:0;z-index:9;opacity:0;pointer-events:none}</style>
    <div id="root"></div><div id="toolbar"></div><script src="${revision}.js"></script></html>`);
}
const result = await runFixture({ fixture: join(here, 'window.cjs'), durationMs: 60_000, env: { ACTIVITY_OUTPUT: output, LAYOUTS_ONLY: layoutsOnly ? '1' : '0' } });
if (result.reason !== 'completed' || result.exitCode !== 0 || !result.cleanupConfirmed) {
  const log = await readFile(join(output, 'run.log'), 'utf8').catch(() => '');
  throw new Error(JSON.stringify(result) + '\n' + log.slice(-1000));
}
const file = join(output, layoutsOnly ? 'layouts.json' : 'report.json');
const report = JSON.parse(await readFile(file, 'utf8'));
validate(report);
console.log(Object.keys(report.layouts).length, 'layouts,', report.clears.length, 'clear actions,', report.samples.length, 'performance samples');
console.log(file);
