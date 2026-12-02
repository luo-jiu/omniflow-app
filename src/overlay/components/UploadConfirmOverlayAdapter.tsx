import React from 'react';
import UploadConfirmModal from '@/features/file-explorer/components/directory-tree/modals/UploadConfirmModal';
import type {
  UploadConfirmOverlayProps,
  UploadConfirmResult,
} from '@/service/overlay/types';
import { UPLOAD_PROVIDER_CHECK_FAILED, type UploadProviderCheckResult, type UploadProviderCheckFailureReason } from '@/shared/upload-confirm-overlay';
import type { OverlayComponentProps } from '../registry';

export const UploadConfirmOverlayAdapter: React.FC<
  OverlayComponentProps<UploadConfirmOverlayProps, UploadConfirmResult>
> = ({ props, onCancel, onCheckUploadProvider }) => {
  const pending = React.useRef<symbol | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<{ storageProvider: string; message: string; reason?: UploadProviderCheckFailureReason }>();
  React.useEffect(() => () => { pending.current = null; }, []);

  const handleConfirm = async (storageProvider: string) => {
    if (pending.current) return;
    const attempt = Symbol();
    pending.current = attempt;
    setError(undefined);
    setLoading(true);

    let result: UploadProviderCheckResult = { available: false, message: UPLOAD_PROVIDER_CHECK_FAILED, reason: 'unverified' };
    try {
      if (onCheckUploadProvider) result = await onCheckUploadProvider(storageProvider);
    } catch {
      // Keep the same form open when the check cannot reach its owner.
    }
    if (pending.current !== attempt || result.available) return;
    pending.current = null;
    setLoading(false);
    setError({ storageProvider, message: result.message, ...(result.reason && { reason: result.reason }) });
  };

  return (
    <UploadConfirmModal
      visible
      defaultProvider={props.defaultProvider}
      fileSummaries={props.fileSummaries}
      okText={props.okText}
      providers={props.providers}
      taskLabel={props.taskLabel}
      targetLabel={props.targetLabel}
      targetNode={props.targetNode}
      title={props.title}
      loading={loading}
      error={error}
      onProviderChange={() => setError(undefined)}
      onConfirm={handleConfirm}
      onCancel={() => {
        pending.current = null;
        onCancel();
      }}
    />
  );
};
