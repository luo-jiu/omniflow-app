import { useContext } from 'react';
import styled from 'styled-components';
import { SegmentedControl, TextSegmentButton } from '@/components/ui/segmented-control';
import { builtInViewerId } from '@/shared/viewer-contribution-id';
import { useI18n } from '@/shared/i18n/react';
import ViewerOptionsButton from './ViewerOptionsButton';
import { CsvViewModeContext } from './viewer-options.context';

const Modes = styled.div`
  display: flex;
  align-items: center;
  flex: none;
  gap: 4px;
  white-space: nowrap;
`;

export function CsvViewModes({ blocked = false }: { blocked?: boolean }) {
  const modes = useContext(CsvViewModeContext);
  const { t } = useI18n();
  if (!modes) return null;
  return <Modes data-csv-modes title={blocked ? t('viewer.csv.finishEditing') : undefined}>
    <SegmentedControl role="group" aria-label={t('viewer.dispatcher.choose')}>
      {(['spreadsheet', 'text'] as const).map(kind => {
        const id = builtInViewerId(kind);
        return <TextSegmentButton key={id} aria-pressed={modes.current === id} disabled={blocked}
          onClick={() => { if (modes.current !== id) modes.choose(id); }}>
          {t(kind === 'text' ? 'viewer.kind.text' : 'viewer.csv.table')}
        </TextSegmentButton>;
      })}
    </SegmentedControl>
    <ViewerOptionsButton disabled={blocked} />
  </Modes>;
}
