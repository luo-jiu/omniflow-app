// Chromium accepts a seek before loadedmetadata as the new resource's start position.
// Set it in the same call that adopts the node so a later pause or seek always wins.
export function moveWorkspaceSurface(parent: HTMLElement, surface: HTMLElement) {
  if (surface.parentElement === parent) return;
  if (surface.ownerDocument === parent.ownerDocument) {
    const target = parent as HTMLElement & { moveBefore?: (node: Node, before: Node | null) => void };
    if (target.moveBefore && parent.isConnected && surface.isConnected) target.moveBefore(surface, null);
    else parent.appendChild(surface);
    return;
  }
  const media = surface.localName === 'video' || surface.localName === 'audio'
    ? [surface as HTMLMediaElement] : Array.from(surface.querySelectorAll<HTMLMediaElement>('video,audio'));
  const states = media.map(element => ({
    element, time: element.currentTime, playing: !element.paused && !element.ended, rate: element.playbackRate,
  }));
  parent.appendChild(surface);
  for (const { element, time, playing, rate } of states) {
    if (Number.isFinite(time) && time > 0 && Math.abs(element.currentTime - time) > 0.01) element.currentTime = time;
    if (element.playbackRate !== rate) element.playbackRate = rate;
    if (playing && element.paused) void element.play().catch(() => undefined);
    else if (!playing && element.autoplay) element.pause();
  }
}
