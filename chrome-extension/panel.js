import { byId, localize, t } from './panel-dom.js';
import { bindImageDrop } from './panel-drop.js';
import { createFolders } from './panel-folders.js';
import { createSession, dropCommand, inProgress } from './panel-session.js';
import { createTaskFeedback } from './panel-tasks.js';

localize();

let windowId;
let connected = false;
let pending;
let timer;
let reconnect = false;

function notify(key) {
  byId('notice').hidden = !key;
  byId('feedback').textContent = key ? t(key) : '';
}

function busy(type) {
  document.body.classList.toggle('waiting', !!type);
  byId('workspace').setAttribute('aria-busy', String(!!type));
  byId('connect').disabled = !!type;
  byId('disconnect').disabled = !!type;
  byId('reload').disabled = !!type;
  const progress = { connect: 'connecting', disconnect: 'disconnecting', save: 'sending' };
  byId('connection').textContent = t(type ? progress[type] ?? 'working' : connected ? 'online' : 'offline');
  byId('connect').textContent = t(type === 'connect' ? 'connecting' : reconnect ? 'retry' : 'connect');
}

function refresh() {
  clearTimeout(timer);
  return session.sync('refresh', { resolve: true });
}

function render(state, previous) {
  const saveButton = document.activeElement?.closest('.save-here');
  const row = saveButton?.closest('[data-destination]');
  connected = state.connected;
  if (connected) reconnect = true;
  pending = state.pending;
  document.body.classList.toggle('online', connected);
  document.body.classList.toggle('has-pending', !!pending);
  byId('intro').hidden = connected;
  byId('workspace').hidden = !connected;
  byId('pending').hidden = !pending;
  byId('connection').textContent = t(connected ? 'online' : 'offline');
  byId('connect').textContent = t(reconnect ? 'retry' : 'connect');
  if (previous.connectionId !== state.connectionId && connected) notify(null);
  folders.update(state);
  if (row && !pending && connected) {
    const focus = row.isConnected && row.querySelector('.folder-name');
    (focus || byId('library')).focus({ preventScroll: true });
  }
  feedback(state);
  clearTimeout(timer);
  if (connected && !document.hidden && state.tasks.some(inProgress)) timer = setTimeout(() => session.sync('refresh'), 3000);
}

async function send(message) {
  if (windowId === undefined) windowId = (await chrome.windows.getCurrent()).id;
  return chrome.runtime.sendMessage({ ...message, windowId });
}

const session = createSession(send, render, notify, busy);
const folders = createFolders(session.request, session.execute);
const feedback = createTaskFeedback(session.execute);

byId('connect').addEventListener('click', () => {
  reconnect = true;
  void session.execute('connect');
});
byId('disconnect').addEventListener('click', () => session.execute('disconnect'));
byId('reload').addEventListener('click', () => {
  notify(null);
  folders.reload();
  void refresh();
});
byId('dismiss').addEventListener('click', () => notify(null));
byId('discard').addEventListener('click', () => {
  if (pending) void session.execute('discard', { id: pending.id });
});
bindImageDrop(document.body, (image, destination) => {
  if (!connected) return notify('notConnected');
  const { error, type, ...fields } = dropCommand(image, destination);
  if (error) return notify(error);
  void session.execute(type, fields);
});

chrome.runtime.onMessage.addListener(event => {
  if (event?.type === 'changed' && (event.windowId === undefined || event.windowId === windowId)) {
    void session.sync();
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearTimeout(timer);
  else refresh();
});
// Switching to the desktop does not always hide a Chrome side panel. Revalidate
// the account on return without continuously polling an idle window.
window.addEventListener('focus', () => {
  if (connected && !document.hidden) void session.sync('refresh');
});
void refresh();
