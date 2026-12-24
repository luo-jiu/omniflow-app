import { useI18n } from '@/shared/i18n/react';
import { useEffect, useState } from 'react';
import styled from 'styled-components';
import { CompactModal } from '@/components/ui/compact-modal';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { inputAppearanceStyles } from '@/components/ui/theme-foundation-styles';

const Body = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  font-size: 12px;
  color: var(--app-text);
  label { display: flex; flex-direction: column; gap: 6px; }
  select { ${inputAppearanceStyles} width: 100%; min-height: 30px; padding: 4px 8px; border-style: solid; border-width: 1px; border-radius: 6px; }
  p { margin: 0; line-height: 1.6; color: var(--app-text-secondary); }
  .viewer-options-warning { color: var(--app-warning-text); }
  .viewer-options-error { color: var(--app-danger-text); }
  .viewer-options-actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
`;

export default function ViewerOptionsDialog({ visible, currentId, candidates, unavailable, failed, error, onChoose, onRetry, onClose, csv }: {
  csv?: boolean;
  visible: boolean;
  currentId: string;
  candidates: readonly { id: string; title: string }[];
  unavailable: boolean;
  failed: boolean;
  error: string;
  onChoose: (id: string, remember: boolean) => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [draftId, setDraftId] = useState(currentId);
  useEffect(() => { if (visible) setDraftId(currentId); }, [visible, currentId]);
  const valid = candidates.some(candidate => candidate.id === draftId);
  return (
    <CompactModal title={t('viewer.dispatcher.settings')} visible={visible}
      width="min(380px, calc(100vw - 32px))" footer={null} onCancel={onClose} maskClosable>
      <Body>
        {unavailable && <p role="status" className="viewer-options-warning">{t('viewer.dispatcher.fallback')}</p>}
        <label>{t('viewer.dispatcher.choose')}
          <select aria-label={t('viewer.dispatcher.choose')} value={draftId} onChange={event => setDraftId(event.target.value)}>
            {candidates.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.title}</option>)}
          </select>
        </label>
        <p>{t(csv ? 'viewer.csv.default' : 'viewer.dispatcher.comicDefault')}</p>
        {error && <p role="alert" className="viewer-options-error">{error}</p>}
        <div className="viewer-options-actions">
          {failed && <ThemeButton onClick={onRetry}>{t('viewer.dispatcher.retry')}</ThemeButton>}
          <ThemeButton disabled={!valid} onClick={() => onChoose(draftId, true)}>{t('viewer.dispatcher.setDefault')}</ThemeButton>
          <ThemeButton $variant="primary" disabled={!valid} onClick={() => onChoose(draftId, false)}>{t('viewer.dispatcher.apply')}</ThemeButton>
        </div>
      </Body>
    </CompactModal>
  );
}
