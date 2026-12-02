import { useI18n } from '@/shared/i18n/react';
import React from 'react';
import { Input } from '@douyinfe/semi-ui';
import { CompactModal } from '@/components/ui/compact-modal';

interface LibraryEditModalProps {
  visible: boolean;
  name: string;
  onNameChange: (value: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

const LibraryEditModal: React.FC<LibraryEditModalProps> = ({
  visible,
  name,
  onNameChange,
  onConfirm,
  onCancel,
}) => {
  const { t } = useI18n();
  return (
    <CompactModal
      title={t('shell.library.renameTitle')}
      visible={visible}
      onOk={onConfirm}
      onCancel={onCancel}
      okText={t('shell.library.save')}
      cancelText={t('common.cancel')}
    >
      <Input
        placeholder={t('shell.library.namePlaceholder')}
        value={name}
        onChange={onNameChange}
        autoFocus
        onEnterPress={onConfirm}
      />
    </CompactModal>
  );
};

export default LibraryEditModal;
