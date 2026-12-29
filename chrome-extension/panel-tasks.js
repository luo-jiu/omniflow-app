import { action, byId, describe, element, icon, label, lang, t } from './panel-dom.js';
import { taskAction, taskCounts } from './panel-session.js';

const time = new Intl.DateTimeFormat(lang, { hour: '2-digit', minute: '2-digit' });
const symbols = { saved: 'done', failed: 'alert', unknown: 'alert', cancelled: 'x' };

function taskRow(task, execute) {
  const { state, requestId } = task;
  const row = element('li', 'task ' + state);
  const name = task.fileName || t('image');
  const info = element('div');
  const title = element('strong', 'ellipsis', name);
  title.title = name;
  const created = new Date(task.createdAt);
  const when = Number.isFinite(created.getTime()) ? time.format(created) : '';
  const crumb = element('p', 'crumb ellipsis', [when, task.location && describe(task.location)].filter(Boolean).join(' · '));
  crumb.title = crumb.textContent;
  const percent = state === 'uploading' && Number.isFinite(task.percent)
    ? Math.min(100, Math.max(0, Math.floor(task.percent))) : null;
  const reason = task.error && state === 'failed' ? ' · ' + t(task.error) : '';
  const status = t(state) + (percent == null ? '' : ' ' + percent + '%') + reason;
  info.append(title, crumb, element('span', 'status', status));
  if (percent != null) {
    const progress = element('progress');
    progress.max = 100;
    progress.value = percent;
    label(progress, status);
    info.append(progress);
  }
  row.append(icon(symbols[state] || 'clock'), info);
  const operation = taskAction(task);
  if (operation) {
    const button = action(t(operation), () => execute(operation, { requestId }));
    button.dataset.request = requestId;
    label(button, t(operation) + ' · ' + name);
    row.append(button);
  }
  return row;
}

export function createActivity(execute) {
  const toggle = byId('activity-toggle');
  const list = byId('tasks');
  toggle.addEventListener('click', () => {
    list.hidden = !list.hidden;
    toggle.setAttribute('aria-expanded', String(!list.hidden));
  });
  return (state, previous) => {
    byId('activity').hidden = !state.connected;
    if (state.connectionId === previous.connectionId && JSON.stringify(state.tasks) === JSON.stringify(previous.tasks)) return;
    const focused = document.activeElement?.dataset.request;
    const summary = Object.entries(taskCounts(state.tasks))
      .filter(([, count]) => count)
      .map(([key, count]) => t(key + 'Count', { count }))
      .join(' · ');
    if (byId('summary').textContent !== summary) byId('summary').textContent = summary;
    const offset = list.scrollTop;
    list.replaceChildren(...state.tasks.map(task => taskRow(task, execute)));
    if (state.connectionId !== previous.connectionId) list.scrollTop = 0;
    else {
      list.scrollTop = offset;
      if (focused) {
        const next = Array.from(list.querySelectorAll('button')).find(button => button.dataset.request === focused);
        (next ?? toggle).focus({ preventScroll: true });
      }
    }
  };
}
