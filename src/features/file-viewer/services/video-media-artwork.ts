type SampledFrame = { url: string; dark: boolean };

function readFrame(video: HTMLVideoElement): SampledFrame | undefined {
  if (!video.videoWidth || !video.videoHeight || video.readyState < 2) return;
  const canvas = document.createElement('canvas');
  const ratio = Math.min(320 / Math.max(video.videoWidth, video.videoHeight), 1);
  canvas.width = Math.max(1, Math.round(video.videoWidth * ratio));
  canvas.height = Math.max(1, Math.round(video.videoHeight * ratio));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return;
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  // Chromium can report dimensions and HAVE_CURRENT_DATA before its first
  // frame can be painted. A clear canvas also serializes as a valid black JPEG.
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  let painted = false;
  let dark = true;
  for (let i = 0; i < pixels.length; i += 4 * 7) {
    if (pixels[i + 3] === 0) continue;
    painted = true;
    if (Math.max(pixels[i], pixels[i + 1], pixels[i + 2]) > 12) {
      dark = false;
      break;
    }
  }
  return painted ? { dark, url: canvas.toDataURL('image/jpeg', 0.82) } : undefined;
}

// Sample the player without seeking it. A separate muted decoder seeks only a
// few frames if CORS prevents serialization or the opening frame is blank.
export function watchVideoFrame(video: HTMLVideoElement, publish: (url: string) => void) {
  let probe: HTMLVideoElement | undefined;
  let sampleUrl: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let callback: number | undefined;
  let directAttempts = 0;
  let finished = false;
  let darkFrame: string | undefined;
  const events = ['loadeddata', 'playing', 'seeked', 'timeupdate'];
  function stop() {
    finished = true;
    for (const event of events) video.removeEventListener(event, capture);
    if (callback !== undefined) video.cancelVideoFrameCallback?.(callback);
    clearTimeout(timer);
    if (sampleUrl) URL.revokeObjectURL(sampleUrl);
    if (!probe) return;
    probe.onloadedmetadata = probe.onseeked = probe.onerror = null;
    probe.removeAttribute('src');
    probe.load();
    probe = undefined;
  }
  function complete(url?: string) {
    if (finished) return;
    stop();
    if (url) publish(url);
  }
  function startProbe(src: string) {
    if (!src || probe) return;
    probe = document.createElement('video');
    probe.muted = true;
    probe.playsInline = true;
    probe.preload = 'metadata';
    probe.crossOrigin = 'anonymous';
    let seekIndex = 0;
    const seekTimes = [0.5, 2, 4];
    function seekProbe() {
      if (!probe || !Number.isFinite(probe.duration) || probe.duration <= 0) return;
      const time = Math.min(seekTimes[seekIndex++], probe.duration / 2);
      if (Math.abs(time - probe.currentTime) < 0.001 || !Number.isFinite(time)) return;
      probe.currentTime = time;
    }
    probe.onloadedmetadata = () => {
      seekIndex = 0;
      seekProbe();
    };
    probe.onseeked = () => {
      if (!probe || probe.seeking) return;
      try {
        const frame = readFrame(probe);
        if (frame && !frame.dark) { complete(frame.url); return; }
        if (frame) darkFrame = frame.url;
        if (seekIndex < seekTimes.length) seekProbe();
      } catch { /* The active player can still supply a committed frame. */ }
    };
    timer = setTimeout(() => complete(darkFrame), 8000);
    probe.onerror = () => {
      if (!probe || !window.electronAPI?.fetchBinary || !/^https?:/i.test(src)) return;
      // Buckets that prohibit CORS can still supply a bounded prefix through
      // the normal desktop transport. Never fetch a whole movie for a poster.
      probe.onerror = null;
      const maxBytes = 2 * 1024 * 1024;
      void window.electronAPI.fetchBinary(src, {
        headers: { Range: `bytes=0-${maxBytes - 1}` }, maxBytes, timeoutMs: 4000,
      }).then(response => {
        if (finished || !probe || (response.status !== 206 && response.status !== 200) || !response.base64) return;
        const bytes = Uint8Array.from(atob(response.base64), char => char.charCodeAt(0));
        const type = String(response.headers['content-type'] || 'video/mp4').split(';')[0];
        sampleUrl = URL.createObjectURL(new Blob([bytes], { type }));
        probe.src = sampleUrl;
      }).catch(() => undefined);
    };
    probe.src = src;
  }
  function capture() {
    if (finished || directAttempts >= 12 || !video.videoWidth || !video.videoHeight || video.readyState < 2) return;
    directAttempts++;
    try {
      const frame = readFrame(video);
      if (frame && !frame.dark) { complete(frame.url); return; }
      if (frame && !video.paused && video.currentTime > 0) darkFrame = frame.url;
    } catch { directAttempts = 12; }
    startProbe(video.currentSrc || video.src);
    if (directAttempts < 12 && callback === undefined && video.requestVideoFrameCallback) {
      callback = video.requestVideoFrameCallback(() => {
        callback = undefined;
        capture();
      });
    }
  }
  for (const event of events) video.addEventListener(event, capture);
  capture();
  return stop;
}
