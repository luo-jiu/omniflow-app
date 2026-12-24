import { useLayoutEffect, useRef, useState } from 'react';
import { Popover } from '@douyinfe/semi-ui';
import MediaHubPopover from '.';
import OutlineIcon from '@/components/ui/outline-icon';
import type { MediaEntry } from '@/contexts/media-registry.context';
import { useMediaRegistry } from '@/hooks/useMediaRegistry';
import { openMediaHubOverlay } from '@/service/overlay/overlay.api';
import { getAppPopupContainer } from '@/utils/popup-container';
import { runtimeLogger } from '@/utils/runtimeLogger';

export function MediaHubButton({ entries, title, nativeSurface = false, onActivate }: {
  entries: MediaEntry[]; title: string; nativeSurface?: boolean; onActivate: (entry: MediaEntry) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const registry = useMediaRegistry();
  const activate = useRef(onActivate);
  useLayoutEffect(() => { activate.current = onActivate; }, [onActivate]);
  const native = nativeSurface && !!window.electronOverlay;
  useLayoutEffect(() => {
    if (!open || !native || !button.current) return;
    const trigger = button.current;
    const snapshot = () => {
      const { right, bottom } = trigger.getBoundingClientRect();
      return {
        anchor: { rightFraction: right / window.innerWidth, bottomFraction: bottom / window.innerHeight },
        entries: registry.getEntries().map(entry => ({ ...entry, mediaSessionWindow: undefined })),
      };
    };
    let live = true;
    const session = openMediaHubOverlay(snapshot(), command => {
      const entry = registry.getEntries().find(item => item.entryId === command.entryId);
      if (!live || !entry) return;
      if (command.action === 'activate') { setOpen(false); activate.current(entry); }
      else if (command.action === 'seek') registry.seek(entry.entryId, command.time);
      else void registry[command.action](entry.entryId);
    });
    let updatePending = false;
    const update = () => {
      if (updatePending) return;
      updatePending = true;
      queueMicrotask(() => {
        updatePending = false;
        if (live) void session.updateProps(snapshot()).catch(() => {});
      });
    };
    const unsubscribe = registry.subscribe(update);
    window.addEventListener('resize', update);
    void session.result.catch(error => runtimeLogger.warn('打开媒体控制中心失败', error))
      .finally(() => { if (live) setOpen(false); });
    return () => {
      live = false;
      unsubscribe();
      window.removeEventListener('resize', update);
      void session.cancel().catch(() => {});
    };
  }, [native, open, registry]);
  const trigger = <button ref={button} type="button" className="toolbar-action-btn" title={title} aria-label={title}
    aria-expanded={open}
    onClick={native ? () => setOpen(value => !value) : undefined}>
    <OutlineIcon name="media-hub" variant="rounded" />
  </button>;
  return native ? trigger : <Popover trigger="click" showArrow={false} position="bottomRight" spacing={6}
    onVisibleChange={setOpen} getPopupContainer={getAppPopupContainer} content={<MediaHubPopover entries={entries} onActivate={onActivate} />}>
    {trigger}
  </Popover>;
}
