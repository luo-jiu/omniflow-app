export interface EmbeddedSubtitleTrack {
  index: number;
  codec: string;
  language: string;
  title: string;
  isDefault: boolean;
  forced: boolean;
  supported: boolean;
}

export interface VideoTrackInfo {
  subtitles: EmbeddedSubtitleTrack[];
  audio: { index: number; codec: string; channels: number } | null;
  video?: { codec: string; frameRate?: number };
}

export interface SubtitleWindow { start: number; duration: number }
export type VideoTrackRequest = { id: string; url: string; libraryId: number | null } & (
  | { kind: 'probe' }
  | { kind: 'subtitle'; index: number; window: SubtitleWindow }
  | { kind: 'audio'; index: number; start: number; sessionId: string }
);

export interface VideoTrackBridge {
  readVideoTrack(request: VideoTrackRequest): Promise<VideoTrackInfo | string>;
  cancelVideoTrack(id: string): void;
}

function languageOf(track: EmbeddedSubtitleTrack) {
  try {
    const lang = new Intl.Locale(track.language.replace(/_/g, '-'));
    if (lang.language && lang.language !== 'und') return lang;
  } catch { /* Some muxers put a free-form label in the language field. */ }
  return null;
}

// Titles may contain the only distinction between two same-language streams.
// The container index is stable regardless of how many tracks we can render.
export function subtitleTrackLabel(track: EmbeddedSubtitleTrack, locale: string) {
  const language = languageOf(track);
  // Container tags can include private extensions accepted by Intl.Locale
  // but rejected by DisplayNames. Only localize the language identifier.
  const localized = language && new Intl.DisplayNames([locale], { type: 'language', fallback: 'none' }).of(language.baseName);
  const name = track.title.trim() || localized || track.language || track.codec.toUpperCase();
  const suffix = localized && !name.toLowerCase().includes(localized.toLowerCase()) ? ' · ' + localized : '';
  return name + suffix + ' · #' + track.index;
}

function preference(track: EmbeddedSubtitleTrack, locale: string) {
  const language = languageOf(track);
  const title = track.title;
  const chinese = locale === 'zh-CN';
  const simplified = /简体|簡體|简中|簡中|简英|简日|\b(?:chs|sc|simplified|hans)\b/iu.test(title)
    || language?.script === 'Hans' || language?.region === 'CN';
  const traditional = /繁[体體中英日]|\b(?:cht|tc|traditional|hant)\b/iu.test(title)
    || language?.script === 'Hant' || language?.region === 'TW' || language?.region === 'HK';
  const matches = chinese ? language?.language === 'zh' || simplified || traditional || /中文/u.test(title)
    : language?.language === 'en' || /\benglish\b|英语|英文/iu.test(title);
  return (matches ? 100 : 0) + (matches && chinese && simplified ? 10 : 0)
    + (track.forced ? 0 : 20) + (track.isDefault ? 5 : 0);
}

export function preferredSubtitleTrack(tracks: readonly EmbeddedSubtitleTrack[], locale: string) {
  let best: EmbeddedSubtitleTrack | undefined;
  let score = -1;
  for (const track of tracks) {
    if (!track.supported) continue;
    const rank = preference(track, locale);
    if (rank > score) { best = track; score = rank; }
  }
  return best;
}
