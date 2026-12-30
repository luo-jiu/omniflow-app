const publicCommands = new Set(['state', 'refresh', 'connect', 'discard']);
const expired = new Set(['sessionChanged', 'notConnected', 'notSignedIn', 'versionMismatch', 'desktopOffline']);
const offline = () => ({ connected: false, tasks: [], recent: [] });

export function dropCommand(image, destination) {
  if (image.error) return image;
  if (!destination) return { type: 'stage', source: image.source };
  const { libraryId, parentId } = destination;
  return { type: 'save', libraryId, parentId, source: image.source };
}

export function changedFolder(previous, state, libraryId) {
  if (!libraryId || state.connectionId !== previous.connectionId) return;
  if (state.notice === 'targetInvalid' && previous.target?.libraryId === libraryId && !state.target) {
    return previous.target;
  }
  const before = [previous.target, ...previous.recent].filter(Boolean);
  return [state.target, ...state.recent].find(folder => folder?.libraryId === libraryId &&
    before.some(old => old.libraryId === libraryId && old.parentId === folder.parentId &&
      (old.path !== folder.path || old.libraryName !== folder.libraryName)));
}

export function inProgress(task) {
  return ['queued', 'reading', 'uploading'].includes(task.state);
}

export function taskAction(task) {
  if (inProgress(task)) return 'cancel';
  if (task.state === 'unknown') return 'recheck';
  if (task.state === 'saved') return 'locate';
  return null;
}

// The first snapshot establishes which requests were already finished. Later
// snapshots may skip the active phase entirely, even for a brand-new request.
export function createTaskNotices(render) {
  let connection, active = [], notices = [];
  const finished = new Set();
  const timers = new Map();

  function publish(reset = false) {
    render([...active, ...notices], dismiss, reset);
  }

  function dismiss(task) {
    if (!notices.includes(task)) return;
    notices = notices.filter(item => item !== task);
    clearTimeout(timers.get(task));
    timers.delete(task);
    publish();
  }

  return ({ connected, connectionId, tasks }) => {
    const reset = !connected || connectionId !== connection;
    if (reset) {
      connection = connected ? connectionId : undefined;
      finished.clear();
      notices = [];
    }
    active = [];
    const fresh = [];
    for (const task of connected ? tasks : []) {
      if (inProgress(task) || task.state === 'unknown') active.push(task);
      else if (!finished.has(task.requestId)) {
        finished.add(task.requestId);
        if (!reset) fresh.push(task);
      }
    }
    // Bound only the feedback. Cancellation and reconciliation stay available.
    let failures = 0, brief = 0;
    notices = [...fresh, ...notices].filter(task => task.state === 'failed' ? ++failures <= 3 : ++brief <= 3);
    for (const [task, timer] of timers) {
      if (notices.includes(task)) continue;
      clearTimeout(timer);
      timers.delete(task);
    }
    for (const task of notices) {
      if (task.state !== 'failed' && !timers.has(task)) timers.set(task, setTimeout(() => dismiss(task), 4000));
    }
    publish(reset);
  };
}

export function createSession(send, render, notify, busy) {
  let state = offline();
  let revision = 0;
  let writing = false;
  let checking = 0;
  let nextRead;

  function publish(next) {
    const previous = state;
    state = next;
    render(next, previous);
    if (next.notice && next.notice !== previous.notice) notify(next.notice);
  }

  async function request(type, fields = {}) {
    const message = { ...fields, type };
    if (!publicCommands.has(type)) {
      if (!state.connected) return { ok: false, error: 'notConnected' };
      message.connectionId = state.connectionId;
    }
    try {
      return await send(message) ?? { ok: false, error: 'desktopOffline' };
    } catch {
      return { ok: false, error: 'desktopOffline' };
    }
  }

  async function read(token, type, fields) {
    const reply = await request(type, fields);
    if (revision !== token) return;
    if (!reply.ok) {
      if (!state.connected || expired.has(reply.error)) publish(offline());
      notify(reply.error);
      return;
    }
    if (state.connected && !reply.connected && !reply.notice) notify('sessionChanged');
    publish(reply);
  }

  // A reset notification can precede the refresh error. Preserve the specific
  // failure, then consume the latest worker state instead of racing two reads.
  async function sync(type = 'state', fields) {
    if (writing || checking) {
      if (!nextRead || fields?.resolve) nextRead = { type, fields };
      return;
    }
    const token = ++revision;
    checking = token;
    await read(token, type, fields);
    if (checking !== token) return;
    checking = 0;
    if (nextRead) {
      const next = nextRead;
      nextRead = undefined;
      await sync(next.type, next.fields);
    }
  }

  async function execute(type, fields) {
    if (writing) { notify('busy'); return false; }
    writing = true;
    checking = 0;
    revision++;
    busy(type);
    notify(null);
    const result = request(type, fields);
    if (type === 'disconnect') publish(offline());
    const reply = await result;
    if (!reply.ok && state.connected && expired.has(reply.error)) publish(offline());
    const snapshot = type === 'connect' || type === 'disconnect';
    if (reply.ok && snapshot) publish(reply);
    // Keep the gesture locked until a consumed pending ID has left the panel.
    if (nextRead || !snapshot) {
      const next = nextRead;
      nextRead = undefined;
      await read(++revision, next?.type ?? 'state', next?.fields);
    }
    writing = false;
    busy(null);
    if (!reply.ok) notify(reply.error);
    if (nextRead) {
      const next = nextRead;
      nextRead = undefined;
      await sync(next.type, next.fields);
    }
    return reply.ok;
  }

  return { request, sync, execute };
}
