import { validMediaPosition, waitForMediaDuration, type MediaPosition } from '../../services/media-resume';

export interface GalleryVideoSelection {
  id: number;
  position: (pending: AbortController) => Promise<MediaPosition | undefined>;
  play: boolean;
}

// Grid entry is passive. Only an explicit skip in the media controls asks the
// next video to play. Either action can be superseded by a seek, mark or play.
export function restoreGalleryVideo(
  video: HTMLVideoElement,
  selection: GalleryVideoSelection,
  pending: { current: GalleryVideoSelection | undefined },
) {
  const controller = new AbortController();
  const resume = new AbortController();
  controller.signal.addEventListener('abort', () => resume.abort(), { once: true });
  const cancel = () => {
    if (pending.current === selection) pending.current = undefined;
    controller.abort();
  };
  video.addEventListener('play', cancel);
  video.addEventListener('seeking', cancel);
  void selection.position(resume).then(async position => {
    if (controller.signal.aborted || pending.current !== selection) return;
    const duration = position ? await waitForMediaDuration(video, controller.signal) : 0;
    if (controller.signal.aborted || pending.current !== selection || !video.paused) return;
    pending.current = undefined;
    if (position && validMediaPosition(position, duration)) video.currentTime = position.seconds;
    if (selection.play) void video.play().catch(() => undefined);
  }).finally(() => resume.abort());
  return () => {
    controller.abort();
    video.removeEventListener('play', cancel);
    video.removeEventListener('seeking', cancel);
  };
}
