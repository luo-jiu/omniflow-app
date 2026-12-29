import { checkRecordingResume, subscribeActivity } from '@/features/personal-activity/services/changes';
import { activityScope } from '@/features/personal-activity/services/activity.api';
import type { TransferredMediaSession } from '@/shared/workspace-file-transfer';
import { getPreparedVersion, prepareActivity, reportActivity } from '@/features/personal-activity/services/progress';
import type { ActivityAnchor, ActivityTarget } from '@/features/personal-activity/types';
import type { SystemVideoWindowStatePayload } from '../../../../electron/service/systemVideoWindowTypes';

export interface MediaActivitySource extends ActivityTarget {
  kind: 'audio' | 'video';
  index?: number;
  totalItems?: number;
  label?: string;
}

export function mediaAnchor(source: MediaActivitySource, seconds: number): ActivityAnchor {
  return { kind: source.kind, seconds, index: source.index, label: source.label };
}

const CHECKPOINT_SECONDS = 15;

// A transferred tab is opened before its viewer and media element mount. Only a
// matching source may take the token, never a different tab with the same file.
const transfers = new Map<string, { session: TransferredMediaSession; scope: string; expires: number }>();
export function queueMediaSession(tabId: string, session: TransferredMediaSession) {
  const scope = activityScope(session.libraryId);
  if (!scope || !session.version || !session.sessionId) return;
  transfers.set(tabId, { session, scope, expires: Date.now() + 60_000 });
  if (transfers.size > 64) transfers.delete(transfers.keys().next().value!);
}

export function discardMediaSession(tabId: string) {
  transfers.delete(tabId);
}

if (typeof window !== 'undefined') {
  window.addEventListener?.('omniflow:auth-session-cleared', () => transfers.clear());
}

function sameMedia(a: MediaActivitySource, b: MediaActivitySource) {
  return a.libraryId === b.libraryId && a.workId === b.workId && a.itemId === b.itemId && a.kind === b.kind;
}

// Only the player that owns the clock records progress. A component can unmount
// or a native window can take over without creating another playback session.
export class MediaActivityRecorder {
  private element?: HTMLMediaElement;
  private source?: MediaActivitySource;
  private sessionId?: string;
  private transferred?: TransferredMediaSession;
  private expectedVersion?: string;
  private external = false;
  private pausedRecording = false;
  private sample?: { seconds: number; time: number; rate: number };
  private duration?: number;
  private ranges: [number, number][] = [];
  private advanced = 0;
  private lastPosition?: number;
  private ended = false;
  private unsubscribe?: () => void;

  private readonly listeners = {
    playing: () => this.start(),
    timeupdate: () => this.tick(),
    ratechange: () => this.tick(),
    waiting: () => this.interrupt(),
    seeking: () => this.interrupt(),
    emptied: () => this.interrupt(),
    error: () => this.interrupt(),
    pause: () => this.stop(),
    ended: () => this.stop(),
  };

  captureForTransfer(): TransferredMediaSession | undefined {
    if (this.transferred) return this.transferred;
    if (!this.source || !this.sessionId) return;
    const version = getPreparedVersion(this.source, this.sessionId);
    if (!version) return;
    const { libraryId, workId, itemId, kind } = this.source;
    return { libraryId, workId, itemId, kind, version, sessionId: this.sessionId };
  }

  bind(element: HTMLMediaElement, source?: MediaActivitySource, tabId?: string | null, alreadyPlaying = false) {
    if (element === this.element && this.source && source && sameMedia(this.source, source)) {
      this.source = source;
      return;
    }
    this.release();
    if (!source || !(source.libraryId > 0 && source.workId > 0 && source.itemId > 0)) return;
    this.element = element;
    this.source = source;
    if (tabId) {
      const transfer = transfers.get(tabId);
      transfers.delete(tabId);
      if (transfer && transfer.expires > Date.now() && sameMedia(transfer.session, source)
        && transfer.scope === activityScope(source.libraryId)) {
        this.transferred = transfer.session;
        this.expectedVersion = transfer.session.version;
      }
    }
    this.unsubscribe = subscribeActivity(source.libraryId, change => {
      if (change.type !== 'control' || (change.workId && change.workId !== source.workId)
        || change.action === 'complete' || change.action === 'uncomplete') return;
      this.ranges = [];
      this.advanced = 0;
      this.ended = false;
      if (this.sessionId) this.expectedVersion ??= getPreparedVersion(source, this.sessionId);
      this.transferred = this.sessionId = this.lastPosition = this.sample = undefined;
      if (change.action === 'pause' || change.action === 'resume') this.pausedRecording = change.action === 'pause';
      // Allow the progress service to invalidate old sessions before preparing
      // the new one. A subscriber added mid-broadcast can receive that same clear.
      queueMicrotask(() => {
        if (this.element === element && !this.sample) this.start();
      });
    });
    for (const [name, listener] of Object.entries(this.listeners)) element.addEventListener(name, listener);
    if (alreadyPlaying) this.start();
  }

  release() {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    if (this.element) {
      if (!this.external) this.stop();
      else this.flush();
      for (const [name, listener] of Object.entries(this.listeners)) this.element.removeEventListener(name, listener);
    }
    this.element = this.source = this.sessionId = this.sample = this.lastPosition = this.duration = undefined;
    this.transferred = this.expectedVersion = undefined;
    this.external = this.ended = this.pausedRecording = false;
  }

  setExternal(external: boolean) {
    if (this.external === external) return;
    if (!this.external) this.stop();
    else this.flush();
    this.external = external;
    this.sample = undefined;
  }

  acceptExternal(clock: SystemVideoWindowStatePayload) {
    if (!this.external || !this.source) return;
    if (this.pausedRecording && clock.audioClockActive && clock.isPlaying) checkRecordingResume(this.source.libraryId);
    if (clock.ended || !clock.isPlaying) {
      this.observe(clock.currentTime, clock.duration, clock.playbackRate, false, clock.ended);
      this.sample = undefined;
      this.flush(clock.ended && this.lastPosition === clock.currentTime);
    } else if (clock.audioClockActive) {
      this.observe(clock.currentTime, clock.duration, clock.playbackRate, true);
    } else {
      // An open native window can have play intent while seeking or buffering.
      this.sample = undefined;
    }
  }

  private start() {
    const el = this.element;
    if (!el || this.external || el.paused || el.seeking || el.ended) return;
    this.observe(el.currentTime, el.duration, el.playbackRate, true);
  }

  private tick() {
    const el = this.element;
    if (!el || this.external) return;
    if (this.pausedRecording && !el.paused && this.source) checkRecordingResume(this.source.libraryId);
    if (!this.sample) return;
    if (el.seeking || el.error) this.interrupt();
    else this.observe(el.currentTime, el.duration, el.playbackRate, false, el.ended);
  }

  private interrupt() {
    if (!this.external) this.sample = undefined;
  }

  private stop() {
    if (this.external) return;
    this.tick();
    this.sample = undefined;
    // Seeking to duration can emit ended without ever playing the final interval.
    this.flush(this.element?.ended && this.lastPosition === this.element.currentTime);
  }

  private observe(seconds: number, duration: number, rate = 1, running = false, ending = false) {
    if (this.pausedRecording || !this.source || !Number.isFinite(seconds) || seconds < 0) return;
    if (Number.isFinite(duration) && duration > 0) this.duration = duration;
    const previous = this.sample;
    if (!previous && !running) return;
    if (!this.sessionId) {
      this.sessionId = this.transferred?.sessionId ?? crypto.randomUUID();
      this.transferred = undefined;
      const { libraryId, workId, itemId } = this.source;
      prepareActivity({ libraryId, workId, itemId }, this.sessionId, this.expectedVersion);
    }
    const time = performance.now();
    this.sample = { seconds, time, rate };
    if (!previous) return;
    const delta = seconds - previous.seconds;
    // Media time is the only evidence. Wall time can veto an implausible
    // discontinuity, but never adds coverage during a stall.
    if (delta <= 0 || delta > (time - previous.time) / 1000 * Math.max(previous.rate, rate) + 0.25) return;
    this.ended = false;
    this.lastPosition = seconds;
    const last = this.ranges[this.ranges.length - 1];
    if (last && last[1] === previous.seconds) last[1] = seconds;
    else this.ranges.push([previous.seconds, seconds]);
    this.advanced += delta;
    if (this.advanced >= CHECKPOINT_SECONDS || this.ranges.length >= 32) this.flush(ending);
  }

  private flush(ended = false) {
    if (!this.source || !this.sessionId || this.lastPosition === undefined
      || (!this.ranges.length && (!ended || this.ended))) return;
    const { libraryId, workId, itemId, totalItems } = this.source;
    this.ended = ended;
    const coverage = this.ranges;
    this.ranges = [];
    this.advanced = 0;
    void reportActivity({
      libraryId, workId, itemId, totalItems, sessionId: this.sessionId,
      anchor: mediaAnchor(this.source, this.lastPosition), coverage, duration: this.duration, ended,
    }).catch(() => { /* The activity service owns retries. Never interrupt playback. */ });
  }
}
