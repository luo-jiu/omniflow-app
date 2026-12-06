import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import styled from 'styled-components';
import { Button } from '@douyinfe/semi-ui';
import { IconCrossStroked } from '@douyinfe/semi-icons';
import { useI18n } from '@/shared/i18n/react';
import { getDocumentPopupContainer } from '@/utils/popup-container';

const Dialog = styled.dialog`
  box-sizing: border-box;
  inset: 0;
  margin: auto;
  padding: 0;
  max-width: calc(100vw - 32px);
  max-height: calc(100dvh - 32px);
  border: 0;
  border-radius: var(--app-radius-medium);
  background: transparent;
  color: var(--app-text);
  box-shadow: var(--app-shadow);
  &::backdrop { background: var(--semi-color-overlay-bg); }
  & .semi-modal { width: 100%; max-width: 100%; margin: 0; }
`;

interface Props {
  ownerDocument: Document;
  title: ReactNode;
  children: ReactNode;
  width: number;
  onCancel: () => void;
  onOk?: () => void;
  okText?: string;
  confirmDisabled?: boolean;
  confirmLoading?: boolean;
  className?: string;
}

export function BookmarkDialog({ ownerDocument, title, children, width, onCancel, onOk, okText,
  confirmDisabled, confirmLoading, className = '' }: Props) {
  const { t } = useI18n();
  const titleId = useId();
  const element = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);
  // A nested editor/picker must join the owning document's modal stack on every mount replay.
  useLayoutEffect(() => {
    const dialog = element.current;
    if (!dialog) return;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-bookmark-autofocus]')?.focus({ preventScroll: true });
    return () => dialog.close();
  }, [ownerDocument]);

  return createPortal(
    <Dialog ref={element} data-bookmark-dialog="" role="dialog" aria-modal="true" aria-labelledby={titleId}
      className={`app-compact-modal ${className}`} style={{ width }}
      onCancel={event => { event.preventDefault(); onCancel(); }}
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }}
      onPointerDown={event => { pressedBackdrop.current = event.target === event.currentTarget; }}
      onClick={event => { if (pressedBackdrop.current && event.target === event.currentTarget) onCancel(); }}>
      <div className="semi-modal">
        <div className="semi-modal-content">
          <div className="semi-modal-header">
            <h2 id={titleId} className="semi-modal-title">{title}</h2>
            <Button className="semi-modal-close" htmlType="button" type="tertiary" theme="borderless"
              aria-label={t('files.dialog.close')} onClick={onCancel} icon={<IconCrossStroked size="small" />} />
          </div>
          <div className="semi-modal-body">{children}</div>
          {onOk && <div className="semi-modal-footer"><div>
            <Button htmlType="button" type="tertiary" onClick={onCancel}>{t('common.cancel')}</Button>
            <Button htmlType="button" type="primary" theme="solid" onClick={onOk}
              disabled={confirmDisabled} loading={confirmLoading}>{okText}</Button>
          </div></div>}
        </div>
      </div>
    </Dialog>,
    getDocumentPopupContainer(ownerDocument),
  );
}
