import { useCallback, useState, type Dispatch, type SetStateAction } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { renameNode } from '@/features/file-explorer/services/file.api';
import { localizeApiError } from '@/service/request/localize-api-error';
import type { Translate } from '@/shared/i18n';
import { runtimeLogger } from '@/utils/runtimeLogger';

export function useArchiveCardRename<Card extends { id: number; title: string }>(
  libraryId: number | null,
  setCards: Dispatch<SetStateAction<Card[]>>,
  t: Translate,
  translate: Translate,
  failureLog: string,
) {
  const [renameDialogVisible, setRenameDialogVisible] = useState(false);
  const [renameSubmitting, setRenameSubmitting] = useState(false);
  const [renameTargetCard, setRenameTargetCard] = useState<Card | null>(null);
  const [renameInput, setRenameInput] = useState('');

  const openRenameDialog = useCallback((card: Card) => {
    setRenameTargetCard(card);
    setRenameInput(card.title);
    setRenameDialogVisible(true);
  }, []);

  const closeRenameDialog = useCallback(() => {
    setRenameDialogVisible(false);
    setRenameTargetCard(null);
  }, []);

  const handleRenameSubmit = useCallback(async () => {
    if (!renameTargetCard) {
      setRenameDialogVisible(false);
      return;
    }
    const nextName = renameInput.trim();
    if (!nextName) {
      Toast.warning(t('files.feedback.nameRequired'));
      return;
    }
    if (nextName === renameTargetCard.title) {
      closeRenameDialog();
      return;
    }

    setRenameSubmitting(true);
    try {
      await renameNode({ libraryId, id: renameTargetCard.id, name: nextName });
      setCards(prev => prev.map(card => (
        card.id === renameTargetCard.id ? { ...card, title: nextName } : card
      )));
      Toast.success(translate('request.rename.succeeded'));
      closeRenameDialog();
    } catch (error) {
      runtimeLogger.error(failureLog, error);
      Toast.error(localizeApiError(error, translate, translate('request.rename.failed')));
    } finally {
      setRenameSubmitting(false);
    }
  }, [closeRenameDialog, failureLog, libraryId, renameInput, renameTargetCard, setCards, t, translate]);

  return {
    renameDialogVisible, renameSubmitting, renameInput, setRenameInput,
    openRenameDialog, closeRenameDialog, handleRenameSubmit,
  };
}
