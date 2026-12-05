import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { BrowserLibraryPickerAction, BrowserLibraryPickerOwnerAction, BrowserLibraryPickerProps, BrowserLibraryPickerReply,
  BrowserLibraryPickerResult, PickerActionAttempt, PickerActionResponse } from '../../src/shared/browser-library-picker';

const ACTION_TIMEOUT_MS = 20_000;
const MAX_PENDING_ACTIONS = 64;
const failed = (): BrowserLibraryPickerReply => ({ type: 'failed' });

type Waiter = {
  action: BrowserLibraryPickerAction;
  finish: (reply: BrowserLibraryPickerReply) => void;
};

export class BrowserLibraryPickerActions {
  private readonly waiters = new Map<string, Waiter>();
  private localDirectory?: string;

  constructor(private props: BrowserLibraryPickerProps,
    private readonly pickLocalDirectory: (initial?: string) => Promise<string | null>) {}

  update(next: BrowserLibraryPickerProps) {
    if (next?.libraryId !== this.props.libraryId || next.mode !== this.props.mode
      || next.initialNodeId !== this.props.initialNodeId || Boolean(next.storage) !== Boolean(this.props.storage)) return false;
    this.props = next;
    return true;
  }

  private offersProvider(alias: unknown): alias is string {
    return typeof alias === 'string' && alias.length > 0 && this.props.storage?.state === 'ready'
      && this.props.storage.options.some(option => option.value === alias);
  }

  private allows(action?: BrowserLibraryPickerAction) {
    switch (action?.type) {
      case 'root': return true;
      case 'branch': return Number.isSafeInteger(action.folderId) && action.folderId > 0;
      case 'start-path': return (this.props.mode === 'capture-save' || action.initialNodeId === this.props.initialNodeId)
        && Number.isSafeInteger(action.initialNodeId) && action.initialNodeId > 0;
      case 'local-directory':
      case 'pick-local-directory': return this.props.mode === 'capture-save' && !this.localPickPending();
      case 'verify-provider': return this.offersProvider(action.alias);
      case 'retry-providers': return this.props.mode !== 'download' && this.props.storage?.state !== 'loading';
      default: return false;
    }
  }

  private localPickPending() {
    return Array.from(this.waiters.values()).some(({ action }) => action.type === 'pick-local-directory');
  }

  request(requestId: string, action: BrowserLibraryPickerAction, dispatch: (attempt: PickerActionAttempt) => void) {
    if (!this.allows(action) || this.waiters.size >= MAX_PENDING_ACTIONS) return failed();
    const attemptId = randomUUID();
    return new Promise<BrowserLibraryPickerReply>(resolve => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = (result: BrowserLibraryPickerReply) => {
        clearTimeout(timer);
        this.waiters.delete(attemptId);
        resolve(result);
      };
      this.waiters.set(attemptId, { action, finish });
      const send = (ownerAction: BrowserLibraryPickerOwnerAction) => {
        if (!this.waiters.has(attemptId)) return;
        timer = setTimeout(() => finish(failed()), ACTION_TIMEOUT_MS);
        try { dispatch({ requestId, action: ownerAction, attemptId }); }
        catch { finish(failed()); }
      };
      if (action.type === 'pick-local-directory') {
        // Choosing a directory is interactive. Start the owner reply timeout after the dialog closes.
        void this.pickLocalDirectory(this.localDirectory).then(
          directoryPath => send({ type: 'pick-local-directory', directoryPath }),
          () => finish(failed()),
        );
      } else send(action);
    });
  }

  reply({ attemptId, result }: PickerActionResponse) {
    const waiter = this.waiters.get(attemptId);
    if (!waiter) return false;
    const action = waiter.action;
    const expected = action.type === 'verify-provider' ? 'verified' : action.type === 'retry-providers' ? 'ack'
      : action.type === 'pick-local-directory' ? 'local-directory' : action.type;
    if (result?.type !== expected && result?.type !== 'failed') {
      waiter.finish(failed());
      return false;
    }
    if (result.type === 'local-directory') {
      if (typeof result.directoryPath !== 'string' || !path.isAbsolute(result.directoryPath) || result.directoryPath.includes('\0')) {
        waiter.finish(failed());
        return false;
      }
      this.localDirectory = result.directoryPath;
    }
    waiter.finish(result);
    return true;
  }

  accepts(result: BrowserLibraryPickerResult | null) {
    if (result?.type === 'cancel') return true;
    if (result?.type === 'local') return this.props.mode === 'capture-save' && Boolean(this.localDirectory) && !this.localPickPending();
    if (result?.type !== 'confirm') return false;
    const node = result.selection?.node;
    return node?.libraryId === this.props.libraryId && node.type === 'dir' && Number.isSafeInteger(node.id) && node.id > 0
      && (this.props.mode !== 'download' ? this.offersProvider(result.storageProvider)
        : result.storageProvider === undefined);
  }

  dispose() {
    for (const waiter of this.waiters.values()) waiter.finish(failed());
    this.localDirectory = undefined;
  }
}
