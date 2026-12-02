import { serializeViewerResourceKey } from '../session/viewer-session-identity';
import type { ViewerResourceKey } from '../session/viewer-session.types';

export function textEditLockName(identity: ViewerResourceKey | null): string | null {
  if (!identity || !globalThis.navigator?.locks || typeof BroadcastChannel !== 'function') return null;
  return 'omniflow.text-edit.v1.' + serializeViewerResourceKey(identity);
}

const ownedDraftFlushes = new Set<() => Promise<boolean>>();
// A replacement viewer in this renderer must wait for its predecessor's draft
// flush and native lock release before probing for a writer in another window.
const closingLeases = new Map<string, Promise<void>>();

export async function flushWindowTextDrafts() {
  const results = await Promise.allSettled(Array.from(ownedDraftFlushes, flush => flush()));
  return results.every(result => result.status === 'fulfilled' && result.value);
}

/**
 * IndexedDB has one recoverable text draft per resource. The browser owns the
 * exclusive lock and releases it even when its renderer exits unexpectedly.
 */
export function openTextEditLease(name: string, callbacks: {
  canHandOff(): boolean;
  flush(): Promise<boolean>;
  changed(owns: boolean): void;
  busy(): void;
}) {
  const flushOwned = () => callbacks.flush();
  const locks = navigator.locks;
  const channel = new BroadcastChannel(name);
  let stopped = false;
  let release: (() => void) | undefined;
  let retry: ReturnType<typeof setTimeout>;
  let claim: AbortController | undefined;
  let acquiring = false;
  let nativeRequest: Promise<void> | undefined;

  async function acquire(wait: boolean) {
    if (stopped || acquiring || release) return;
    acquiring = true;
    // Also skip a mount that React cleaned up before the first probe was sent.
    await closingLeases.get(name);
    if (stopped) return;
    const controller = new AbortController();
    if (wait) claim = controller;
    // Queue the requesting window before asking the owner to release. Background
    // readers only probe with ifAvailable, so they cannot cut ahead of this request.
    nativeRequest = locks.request(name, wait ? { signal: controller.signal } : { ifAvailable: true }, async lock => {
      if (!lock || stopped) return;
      claim = undefined;
      const held = new Promise<void>(resolve => { release = resolve; });
      ownedDraftFlushes.add(flushOwned);
      if (ownedDraftFlushes.size === 1 && typeof window !== 'undefined') window.electronWindow?.setEditorsActive?.(true);
      callbacks.changed(true);
      await held;
      ownedDraftFlushes.delete(flushOwned);
      if (!ownedDraftFlushes.size && typeof window !== 'undefined') window.electronWindow?.setEditorsActive?.(false);
      release = undefined;
    });
    const timeout = wait ? setTimeout(() => controller.abort(), 1800) : undefined;
    if (wait) channel.postMessage('request');
    try {
      await nativeRequest;
      if (!stopped) callbacks.changed(false);
    } catch {
      if (!stopped && wait && controller.signal.aborted) callbacks.busy();
      if (!stopped) callbacks.changed(false);
    } finally {
      clearTimeout(timeout);
      nativeRequest = undefined;
      acquiring = false;
      claim = undefined;
      if (!stopped) retry = setTimeout(() => void acquire(false), 2500);
    }
  }

  channel.onmessage = ({ data }) => {
    if (data === 'released' && !release) { clearTimeout(retry); void acquire(false); }
    if (data === 'request' && release && callbacks.canHandOff()) release();
  };
  void acquire(false);
  return {
    request() { clearTimeout(retry); void acquire(true); },
    close() {
      if (stopped) return;
      stopped = true;
      clearTimeout(retry);
      claim?.abort();
      channel.onmessage = null;
      if (!nativeRequest) {
        channel.close();
        return;
      }
      const settled = Promise.allSettled([closingLeases.get(name), nativeRequest]).then(() => {
        if (closingLeases.get(name) === settled) closingLeases.delete(name);
        channel.postMessage('released');
        channel.close();
      });
      closingLeases.set(name, settled);
      if (release) void callbacks.flush().then(release, release);
    },
  };
}
