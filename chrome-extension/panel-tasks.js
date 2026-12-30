import { action, byId, describe, element, icon, label, t } from './panel-dom.js';
import { createTaskNotices, taskAction } from './panel-session.js';

const symbols = { saved: 'done', failed: 'alert', unknown: 'alert', cancelled: 'x' };

function taskRow(task, execute, dismiss) {
  const { state, requestId } = task;
  const row = element('li', 'task ' + state);
  const name = task.fileName || t('image');
  const info = element('div');
  const title = element('strong', 'ellipsis', name);
  title.title = name;
  info.append(title);
  if (task.location) {
    const crumb = element('p', 'crumb ellipsis', describe(task.location));
    crumb.title = crumb.textContent;
    info.append(crumb);
  }
  const percent = state === 'uploading' && Number.isFinite(task.percent)
    ? Math.min(100, Math.max(0, Math.floor(task.percent))) : null;
  const reason = state === 'failed' ? ' · ' + t(task.error || 'uploadFailed') : '';
  const status = t(state) + (percent == null ? '' : ' ' + percent + '%') + reason;
  info.append(element('span', 'status', status));
  if (percent != null) {
    const progress = element('progress');
    progress.max = 100;
    progress.value = percent;
    label(progress, status);
    info.append(progress);
  }
  row.append(icon(symbols[state] || 'clock'), info);
  const operation = taskAction(task);
  if (operation || state === 'failed') {
    const button = operation
      ? action(t(operation), () => execute(operation, { requestId }))
      : action('', () => dismiss(task), 'action dismiss');
    if (!operation) button.append(icon('x'));
    button.dataset.request = requestId;
    label(button, t(operation || 'dismiss') + ' · ' + name);
    row.append(button);
  }
  return row;
}

export function createTaskFeedback(execute) {
  const list = byId('tasks');
  let previous;
  return createTaskNotices((tasks, dismiss, reset) => {
    const signature = JSON.stringify(tasks);
    if (!reset && signature === previous) return;
    previous = signature;
    const focused = !reset && document.activeElement?.dataset.request;
    const offset = reset ? 0 : list.scrollTop;
    list.replaceChildren(...tasks.map(task => taskRow(task, execute, dismiss)));
    list.hidden = !tasks.length;
    list.scrollTop = tasks.length ? offset : 0;
    if (focused) {
      const next = Array.from(list.querySelectorAll('button')).find(button => button.dataset.request === focused);
      next?.focus({ preventScroll: true });
    }
  });
}
