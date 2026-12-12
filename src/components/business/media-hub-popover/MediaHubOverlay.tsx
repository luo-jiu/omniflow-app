import { useEffect } from 'react';
import MediaHubPopover from '.';
import type { MediaHubAction, MediaHubOverlayProps } from '@/shared/media-hub-overlay';

export function MediaHubOverlay({ requestId, props, onCancel }: {
  requestId: string; props: MediaHubOverlayProps; onCancel: () => void;
}) {
  useEffect(() => {
    const cancel = (event: KeyboardEvent) => { if (event.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, [onCancel]);
  const send = (command: MediaHubAction) => { void window.electronOverlayHost.sendMediaHubAction({ requestId, command }); };
  const top = `clamp(8px, calc(${props.anchor.bottomFraction * 100}vh + 6px), calc(100vh - 48px))`;
  return <div style={{ position: 'fixed', inset: 0 }} onMouseDown={e => { if (e.target === e.currentTarget) onCancel(); }}>
    <div role="dialog" style={{
      position: 'absolute', top, right: `clamp(8px, ${(1 - props.anchor.rightFraction) * 100}vw, max(8px, calc(100vw - 376px)))`,
      maxWidth: 'calc(100vw - 16px)', maxHeight: `calc(100vh - ${top} - 8px)`, overflow: 'auto',
      background: 'var(--app-bg-elevated)', border: '1px solid var(--app-border)', borderRadius: 'var(--app-radius-medium)',
      boxShadow: '0 6px 20px rgb(0 0 0 / 14%)',
    }}>
      <MediaHubPopover entries={props.entries} onActivate={entry => send({ entryId: entry.entryId, action: 'activate' })}
        controls={{
          play: entryId => send({ entryId, action: 'play' }), pause: entryId => send({ entryId, action: 'pause' }),
          previousTrack: entryId => send({ entryId, action: 'previousTrack' }), nextTrack: entryId => send({ entryId, action: 'nextTrack' }),
          seek: (entryId, time) => send({ entryId, action: 'seek', time }), dismiss: entryId => send({ entryId, action: 'dismiss' }),
        }} />
    </div>
  </div>;
}
