'use strict';
const assert = require('node:assert/strict');
const withFixtureHover = require('../computer-use/fixture-hover.cjs');

module.exports = async function memorySaver({ wc, js, waitFor, ready, click, row, origin }) {
  const preview = '[data-workspace-content-slot] .markdown-stage';
  const line = '[data-workspace-content-slot] .cm-content .cm-line';
  const tabSelector = '[data-file-tab-id]';
  const mode = level => js(`(() => {
    const key = 'omniflow:memory-saver:v1:files:user:701';
    localStorage.setItem(key, ${JSON.stringify(level)});
    window.dispatchEvent(new StorageEvent('storage', { key }));
  })()`);
  const tab = name => js(`[...document.querySelectorAll('${tabSelector}')].find(el => el.textContent.includes(${JSON.stringify(name)}))?.dataset.fileTabId`);
  const count = selector => js(`document.querySelectorAll(${JSON.stringify(selector)}).length`);
  const open = id => click(row(1100, id), 2, 3);
  const button = id => '[data-file-tab-id=' + JSON.stringify(id) + ']';
  const select = id => click(button(id), 1, 2);
  const edited = () => js(`document.querySelector('${line}')?.textContent.includes('未保存')`);

  await mode('off');
  const streamState = async () => (await fetch(origin + '/stream-state')).text();
  await open(3013);
  await waitFor(async () => await streamState() === 'started', 'document response in progress');
  const stream = await tab('stream');
  assert.ok(stream);
  const close = button(stream) + ' [data-tab-close]';
  await click(close, 1, 2);
  await waitFor(async () => await streamState() === 'aborted', 'server saw tab close cancel the read');
  await waitFor(async () => await count(tabSelector) === 0, 'closed streaming viewer');
  await open(3013);
  await waitFor(() => js(`document.querySelector('${line}')?.textContent.includes('断点读取')`), 'complete document reopened');
  await click(button(await tab('stream')) + ' [data-tab-close]', 1, 2);
  await waitFor(async () => await count(tabSelector) === 0, 'closed reloaded viewer');

  await open(3010);
  await waitFor(() => js(`document.querySelector('${preview}')?.scrollHeight > 1600`), 'markdown');
  const reader = await tab('reading');
  assert.ok(reader);
  const offset = await js(`(() => { const el = document.querySelector('${preview}'); el.scrollTop = 341; return el.scrollTop })()`);
  assert.ok(offset > 300);

  await open(3011);
  await waitFor(() => js(`document.querySelector('${line}')?.textContent.includes('3011')`), 'draft loaded');
  await click(line, 1, 3);
  await waitFor(() => js("document.activeElement?.matches('.cm-content[contenteditable=true]')"), 'editable focus');
  await wc.insertText('未保存');
  await waitFor(edited, 'real text edit');
  const draft = await tab('draft');
  assert.ok(draft && draft !== reader);
  await open(3012);
  await waitFor(() => js(`document.querySelector('${line}')?.textContent.includes('3012')`), 'third viewer');
  assert.equal(await count(tabSelector), 3);

  // Re-enable policy after advancing only the synthetic renderer's monotonic clock.
  // With the feature off both background instances remain mounted.
  await js(`(() => {
    const now = performance.now.bind(performance);
    Object.defineProperty(performance, 'now', { configurable: true, value: () => now() + 61 * 60_000 });
  })()`);
  assert.equal(await count('.markdown-stage'), 1);
  assert.equal(await count('.cm-editor'), 2);
  await mode('balanced');
  await waitFor(async () => await count('.markdown-stage') === 0, 'idle markdown unmounted');
  assert.equal(await count('.cm-editor'), 2);
  assert.equal(await count(tabSelector), 3);
  await withFixtureHover(wc, async move => {
    const { x, y } = await ready(button(reader), 2);
    await move(x + 3, y);
    await move(x, y);
    await waitFor(async () => {
      const hint = await js(`document.getElementById(document.querySelector('${button(reader)}')?.getAttribute('aria-describedby'))?.innerText`);
      return /已休眠|Viewer inactive/.test(hint) && /多标签共享|shared by tabs/.test(hint);
    }, 'inactive file hint');
    assert.equal(await count('.markdown-stage'), 0, 'hover must not load an inactive viewer');
  });
  await select(draft);
  await waitFor(edited, 'draft preserved');
  await select(reader);
  await waitFor(() => js(`Math.abs(document.querySelector('${preview}')?.scrollTop - ${offset}) < 2`), 'reading position');
  assert.equal(await count(tabSelector), 3);
  return { restored: true, cancelledRead: true, offset, tabs: 3 };
};
