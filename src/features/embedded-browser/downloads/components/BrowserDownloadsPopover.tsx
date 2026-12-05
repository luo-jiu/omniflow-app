import type { CSSProperties } from 'react';
import type {
  BrowserDownloadAction, BrowserDownloadsOverlayProps, BrowserDownloadsOverlayResult,
} from '@/service/overlay/types';
import { BrowserDownloadsPanel } from './BrowserDownloadsPanel';

interface Props {
  props: BrowserDownloadsOverlayProps;
  onCancel: () => void;
  onResolve: (result: BrowserDownloadsOverlayResult) => void;
}

export function BrowserDownloadsPopover({ props: { items, anchor }, onResolve, onCancel }: Props) {
  const action = (name: BrowserDownloadAction) => (downloadId: string) => {
    onResolve({ type: 'action', action: name, downloadId });
  };
  const top = `clamp(8px, calc(${anchor.bottomFraction * 100}vh + 6px), calc(100vh - 48px))`;
  const bubbleStyle: CSSProperties = {
    position: 'absolute',
    width: 'min(360px, calc(100vw - 16px))',
    top,
    right: `clamp(8px, ${(1 - anchor.rightFraction) * 100}vw, max(8px, calc(100vw - 368px)))`,
    maxHeight: `min(480px, calc(100vh - ${top} - 8px))`,
    display: 'flex',
    flexDirection: 'column',
  };
  return (
    <div
      role="presentation"
      style={{ position: 'fixed', inset: 0, zIndex: 1100 }}
      onClick={event => { if (event.target === event.currentTarget) onCancel(); }}
      onContextMenu={event => {
        if (event.target === event.currentTarget) {
          event.preventDefault();
          onCancel();
        }
      }}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onCancel();
        }
      }}
    >
      <div style={bubbleStyle}>
        <BrowserDownloadsPanel
          items={items} onClose={onCancel}
          onChooseDirectory={action('choose-directory')} onClearTarget={action('clear-target')}
          onSaveLocal={action('save-local')} onDiscard={action('discard')}
          onCancel={action('cancel-download')} onRetryImport={action('retry-import')} onRetryCapture={action('retry-capture')} onReveal={action('reveal')}
        />
      </div>
    </div>
  );
}
