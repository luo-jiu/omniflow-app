import { createContext } from 'react';
import type { ViewerSessionAdapter } from './viewer-session.types';
import type { FileViewerFileType } from '@/shared/file-viewer-types';

// A hidden portal has no layout. Read the viewer's own compact payload while its
// anchors still have positions. Changes to media playback remain live backstage.
export class ViewerParking {
  private readonly listeners = new Set<(parking: boolean) => void>();
  private isParked = false;

  setParked(parking: boolean) {
    this.isParked = parking;
    for (const listener of this.listeners) listener(parking);
  }

  bind<T>(kind: FileViewerFileType, adapter: ViewerSessionAdapter<T>) {
    if (kind === 'video' || kind === 'asmr' || kind === 'audio') {
      return { adapter, release: () => {} };
    }
    let parked: T | null = null;
    const onChange = (parking: boolean) => {
      parked = null;
      if (!parking) return;
      try { parked = adapter.capture(); }
      catch { /* The registry will still require a successful capture before eviction. */ }
    };
    this.listeners.add(onChange);
    return {
      adapter: {
        ...adapter,
        capture: () => parked ?? adapter.capture(),
        restore: (payload: T) => {
          adapter.restore(payload);
          // A late restore supersedes the pre-hide position. Hidden layout cannot measure it again.
          if (this.isParked) parked = payload;
        },
      },
      release: () => { this.listeners.delete(onChange); },
    };
  }
}

export const ViewerParkingContext = createContext<ViewerParking | null>(null);
