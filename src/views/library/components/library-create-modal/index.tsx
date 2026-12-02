import { useI18n } from '@/shared/i18n/react';
import React from 'react';
import { Input } from '@douyinfe/semi-ui';
import { CompactModal } from '@/components/ui/compact-modal';

interface LibraryCreateModalProps {
  visible: boolean;
  name: string;
  onNameChange: (value: string) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

const LibraryCreateModal: React.FC<LibraryCreateModalProps> = ({
  visible,
  name,
  onNameChange,
  onConfirm,
  onCancel
}) => {
  const { t } = useI18n();
  return (
    <CompactModal
      title={t('shell.library.create')}
      visible={visible}
      onOk={onConfirm}
      onCancel={onCancel}
      okText={t('shell.library.createAction')}
      cancelText={t('common.cancel')}
    >
      <Input
        placeholder={t('shell.library.createName')}
        value={name}
        onChange={onNameChange}
        autoFocus
        onEnterPress={onConfirm}
      />
    </CompactModal>
  );
};

export default LibraryCreateModal;
