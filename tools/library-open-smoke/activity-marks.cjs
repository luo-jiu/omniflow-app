'use strict';
const assert = require('node:assert/strict');
const { writeFile } = require('node:fs/promises');
const { setTimeout: delay } = require('node:timers/promises');

module.exports = async function activityMarks({ wc, js, waitFor, ready, click, row }) {
  const pane = '[data-workspace-content-slot] .mark-column';
  const tab = '[data-file-tab-id="system:marks"]';
  const link = '#activity-mark-3';
  const reader = '[data-workspace-content-slot] .markdown-stage';
  const section = '[data-settings-section="personalization"]';
  const settings = '[data-file-tab-id="system:settings"]';
  async function close(selector) {
    await click(selector + ' [data-tab-close]', 1, 2);
    await waitFor(() => js(`!document.querySelector('${selector}')`), 'closed ' + selector);
  }
  async function openMarks() {
    await waitFor(() => js(`(() => {
      const button = [...document.querySelectorAll('[data-directory-tree-section] button')]
        .find(e => ['我的标记', 'My marks'].includes(e.innerText.trim()));
      if (!button) return false;
      button.setAttribute('data-fixture-marks', '');
      button.scrollIntoView({ block: 'center', behavior: 'instant' });
      return true;
    })()`), 'marks sidebar');
    await click('[data-fixture-marks]', 1, 2);
    await ready(pane + ' .mark-heading', 2);
  }
  const selection = () => js(`[...document.querySelectorAll('[data-node-key][data-tree-selection]')].map(e => e.dataset.nodeKey)`);
  await js(`document.querySelector('${row(1100, 3011)}').scrollIntoView({ block: 'center', behavior: 'instant' })`);
  await click(row(1100, 3010), 1, 2);
  const end = await ready(row(1100, 3011), 2);
  for (const type of ['mouseDown', 'mouseUp']) {
    wc.sendInputEvent({ type, ...end, button: 'left', clickCount: 1, modifiers: ['shift'] });
  }
  await waitFor(async () => (await selection()).length > 1, 'tree multi-selection');
  const selected = await selection();
  await openMarks();
  await openMarks();
  assert.equal(await js(`document.querySelectorAll('${tab}').length`), 1);
  await click(pane + ' .mark-heading', 1);
  await waitFor(() => js(`document.querySelector('${pane} ul').hidden`), 'collapsed group');
  const scrollTop = await js(`(() => {
    const list = document.querySelector('${pane}').parentElement;
    list.scrollTop = 74;
    return list.scrollTop;
  })()`);
  assert.ok(scrollTop > 0);
  await click(link, 1, 2);
  await waitFor(() => js(`document.querySelector('${reader}')?.scrollHeight > 1600`), 'markdown preview');
  // Include the passive reading timer, to catch delayed restore and accidental writes.
  await delay(2400);
  // Measure against the actual tab rail, independently of the viewer's scroll math.
  const readable = selector => js(`(() => {
    const stage = document.querySelector('${reader}');
    const target = stage.querySelector('${selector}');
    const rect = target.getBoundingClientRect();
    const viewport = stage.getBoundingClientRect();
    const edge = Math.max(viewport.top, document.querySelector('.file-tabs-bar').getBoundingClientRect().bottom);
    const gap = rect.top - edge;
    if (gap < -0.5 || gap > 24 || rect.bottom > viewport.bottom
      || !target.contains(document.elementFromPoint(rect.left + 20, rect.top + rect.height / 2))) return false;
    return { line: target.dataset.readingLine, top: rect.top, edge };
  })()`);
  const paragraph = await readable('p[data-reading-line="101"]');
  assert.equal(paragraph.line, '101', 'First paragraph must be readable below the tabs');
  const workMarks = '.app-compact-modal .mark-column';
  async function openInViewer(index, selector) {
    await click('button[title="本作品的标记"], button[title="Marks in this work"]', 1, 2);
    await ready(workMarks + ' .mark-link', 2);
    assert.equal(await js(`document.querySelectorAll('${workMarks} article').length`), 1);
    await click(workMarks + ' li:nth-child(' + index + ') .mark-link', 1, 2);
    return waitFor(() => readable(selector), 'readable ' + selector);
  }
  const list = await openInViewer(3, 'ul > li:nth-child(180)');
  const table = await openInViewer(4, 'tbody > tr:nth-child(180)');
  await writeFile(process.env.OMNIFLOW_LIBRARY_SMOKE_SAMPLE + '.table.png', (await wc.capturePage()).toPNG());
  const second = await openInViewer(2, 'p[data-reading-line="155"]');
  await click('button[title="添加标记"], button[title="Add mark"]', 1, 2);
  await waitFor(() => js(`document.querySelector('button[title="添加标记"], button[title="Add mark"]')?.disabled === false`),
    'mark saved');
  await click('button[title="返回我的标记"], button[title="Back to my marks"]', 1, 2);
  await ready(link, 2);
  await waitFor(() => js(`Boolean(document.querySelector('#activity-mark-56'))`), 'new mark shown in My marks');
  assert.ok(await js(`document.querySelector('${pane} ul').hidden
    && document.querySelector('${pane}').parentElement.scrollTop === ${scrollTop}`), 'marks retained');
  assert.deepEqual(await selection(), selected);
  await click(link + ' + button', 1, 2);
  await waitFor(() => js(`document.activeElement?.matches('${pane} textarea')`), 'focused mark editor');
  await wc.insertText('笔记');
  await click(pane + ' button[type="submit"]', 1, 2);
  const updated = () => js(`document.querySelector('${link}')?.textContent.includes('笔记')`);
  await waitFor(updated, 'reloaded edited mark');
  await close(tab);

  await click('.footer-btn[title="设置"], .footer-btn[title="Settings"]', 1, 2);
  const toggle = section + ' .setting-item:first-of-type .semi-switch';
  const checked = value => waitFor(() => js(`document.querySelector('${toggle} input[role="switch"]:enabled')?.checked === ${value}`),
    'recording switch ' + value);
  await checked(true);
  await js(`document.querySelector('${toggle}').scrollIntoView({ block: 'center', behavior: 'instant' })`);
  await click(toggle, 1, 3);
  await checked(false);
  await click(toggle, 1, 3);
  await checked(true);
  await click(section + ' .setting-item:nth-of-type(2) button', 1, 3);
  const confirm = '.app-compact-confirm .semi-modal-footer button:last-child';
  await click(confirm, 1, 3);
  await waitFor(() => js(`!document.querySelector('${confirm}')`), 'confirmed library clear');
  // Recreate the page rather than asserting against pre-clear UI state.
  await openMarks();
  await ready(link, 2);
  assert.ok(await updated(), 'library clear must retain manual notes');
  await click(link + ' + button + button', 1, 2);
  await click(confirm, 1, 3);
  await waitFor(() => js(`!document.querySelector('${link}') && document.querySelector('#activity-mark-55')
    && document.querySelector('#activity-mark-4')
    && !document.querySelector('${confirm}')`), 'deleted only the chosen mark');
  await close(tab);
  await close(settings);
  await close('[data-file-tab-id]');
  return { scrollTop, line: paragraph.line, viewerLine: second.line, selected, paragraph, list, table };
};
