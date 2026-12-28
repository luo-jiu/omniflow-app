import { memo } from 'react';
import { useI18n } from '@/shared/i18n/react';

interface Props {
  width: number;
  height: number;
  duration: string | null;
  videoCodec?: string;
  frameRate?: number;
  audioCodec?: string;
  audioChannels?: number;
}

export const VideoInformation = memo(function VideoInformation({
  width, height, duration, videoCodec, frameRate, audioCodec, audioChannels,
}: Props) {
  const { t } = useI18n();
  const audio = [audioCodec?.toUpperCase(), audioChannels && t('viewer.video.channels', { count: audioChannels })]
    .filter(Boolean).join(' · ');
  const rows = [
    [t('viewer.video.resolution'), width && height && `${width} × ${height}`],
    [t('viewer.video.duration'), duration],
    [t('viewer.video.videoCodec'), videoCodec?.toUpperCase()],
    [t('viewer.video.frameRate'), frameRate && `${frameRate} fps`],
    [t('viewer.video.sourceAudio'), audio],
  ] as const;
  if (!rows.some(([, value]) => value)) return null;
  return (
    <section className="video-information" aria-label={t('viewer.video.information')}>
      <h2>{t('viewer.video.information')}</h2>
      <dl>
        {rows.map(([label, value]) => value ? (
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
        ) : null)}
      </dl>
    </section>
  );
});
