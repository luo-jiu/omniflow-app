import type { AppLocale } from '@/shared/i18n';
import type { AudioMetadata } from '../../services/audio-metadata';
import type { AudioArchiveCard } from './audio-viewer-content';

export interface AudioTrackInfo {
  embedded?: AudioMetadata;
  lyrics?: AudioMetadata;
  mediaFileName?: string;
  subtitleFileName?: string;
  durationSeconds?: number | null;
}

export function cleanAudioField(value?: string) {
  const text = value?.trim().replace(/\s+/g, ' ');
  if (!text || /^(?:unknown(?: artist| album| title)?|未知(?:艺术家|歌手|专辑|曲目)?|n\/a|null)$/iu.test(text)) return undefined;
  return text;
}

function artistNames(value: string | undefined) {
  const names = value?.split(/\s+\/\s+|[;；、，]|(?<=\p{Script=Han}),\s*(?=\p{Script=Han})/u)
    .map(cleanAudioField).filter((part): part is string => Boolean(part));
  return [...new Set(names)];
}

function fromName(name: string, knownTitle?: string, lyric = false): AudioMetadata {
  // A compact hyphen is ambiguous unless a tag or the song folder confirms the title.
  const spaced = /^(.+?)\s+[-–—]\s+(.+)$/u.exec(name);
  const match = spaced ?? (knownTitle && /^(.+?)-(.+)$/u.exec(name));
  if (!match) return {};
  const left = match[1].trim(), right = match[2].trim();
  if (!left || !right || /^\d+$/u.test(left)) return {};
  const matches = (value: string) => value.normalize('NFKC').toLowerCase() === knownTitle?.normalize('NFKC').toLowerCase();
  if (matches(left) && !/^\d+$/u.test(right)) return { title: left, artist: right };
  if (matches(right)) return { title: right, artist: left };
  if (lyric || knownTitle || !spaced || /\s+[-–—]\s+/u.test(right)) return {};
  return { title: right, artist: left };
}

export function describeAudioCard(card: AudioArchiveCard, info: AudioTrackInfo | undefined, locale: AppLocale): AudioArchiveCard {
  const embedded = info?.embedded;
  const lyrics = info?.lyrics;
  const titleTag = cleanAudioField(embedded?.title) ?? cleanAudioField(lyrics?.title);
  const media = info?.mediaFileName || card.mediaFileName || (card.mediaNodeId === card.id ? card.title : '');
  const stem = media.replace(/\.(?:mp3|wav|aac|flac|m4a|ogg|oga|opus)$/iu, '').trim();
  const folderTitle = card.id !== card.mediaNodeId && card.title !== stem ? card.title : undefined;
  const fromAudio = fromName(stem, titleTag ?? folderTitle);
  const title = titleTag ?? fromAudio.title ?? card.title;
  const lyricStem = info?.subtitleFileName?.replace(/\.(?:qrc\.xml|lrc|qrc|srt|vtt)$/iu, '').replace(/\s*\[\d+\]$/u, '');
  const fromLyric = lyricStem && fromName(lyricStem, title, true).artist;
  const fileArtists = artistNames(fromAudio.artist ?? fromLyric);
  const taggedArtists = artistNames(cleanAudioField(embedded?.artist) ?? cleanAudioField(lyrics?.artist));
  // Preserve spaces in names unless a file explicitly separates the same artists.
  const artists = !taggedArtists.length || fileArtists.join(' ') === taggedArtists.join(' ') ? fileArtists : taggedArtists;
  return {
    ...card, sourceTitle: card.title, title, artist: artists.join(locale === 'zh-CN' ? '、' : ', ') || undefined,
    album: cleanAudioField(embedded?.album) ?? cleanAudioField(lyrics?.album),
    durationSeconds: card.durationSeconds ?? info?.durationSeconds,
  };
}
