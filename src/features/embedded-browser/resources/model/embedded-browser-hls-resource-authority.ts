import type {
  EmbeddedBrowserResourceStateSnapshot,
} from '../types';

function normalizeIdentifier(value: unknown) {
  return String(value ?? '').trim();
}

export function resolveCapturedHlsManifestResourceId(
  snapshot: EmbeddedBrowserResourceStateSnapshot | null,
  tabId: string,
  manifestUrl: string,
) {
  const normalizedTabId = normalizeIdentifier(tabId);
  const normalizedManifestUrl = normalizeIdentifier(manifestUrl);
  if (
    snapshot?.status !== 'active'
    || snapshot.tabId !== normalizedTabId
    || !normalizedTabId
    || !normalizedManifestUrl
  ) {
    return null;
  }
  let latest: (typeof snapshot.resources)[number] | undefined;
  for (const resource of snapshot.resources) {
    if (resource.tabId === normalizedTabId && resource.url === normalizedManifestUrl
      && (!latest || resource.capturedAt >= latest.capturedAt)) latest = resource;
  }
  return latest?.id || null;
}

export function resolveCapturedHlsTrackResourceIds(
  snapshot: EmbeddedBrowserResourceStateSnapshot | null,
  input: {
    audioManifestUrl: string;
    tabId: string;
    videoManifestUrl: string;
  },
) {
  const videoResourceId = resolveCapturedHlsManifestResourceId(
    snapshot,
    input.tabId,
    input.videoManifestUrl,
  );
  const audioResourceId = resolveCapturedHlsManifestResourceId(
    snapshot,
    input.tabId,
    input.audioManifestUrl,
  );
  return videoResourceId && audioResourceId
    ? { audioResourceId, videoResourceId }
    : null;
}
