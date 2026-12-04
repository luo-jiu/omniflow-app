import React from 'react';
import { getNumberFormatter } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { WorkspaceVisibilityContext } from '@/components/ui/workspace-visibility';
import { ImagePreview } from '@douyinfe/semi-ui';
import { Minus, Plus } from 'lucide-react';
import styled, { createGlobalStyle } from 'styled-components';
import { getAppPopupContainer } from '@/utils/popup-container';
import type { AgentAttachment, AgentAttachmentScope } from '@/shared/agent/agent-attachments';
import { previewAgentAttachment } from '../services/agent.api';
import type { AgentComputerPointerPlan } from '../agent-computer-pointer-plan';
import { createAgentComputerPointerPreview } from '../agent-computer-pointer-preview';
import { AppearanceViewContext } from '@/features/appearance/appearance.context';
import { resolveComputerPointerAccent } from '@/shared/computer-use/pointer-appearance';

const PreviewImageStyles = createGlobalStyle`
  .agent-attachment-preview .semi-image-preview-image-img {
    border-radius: var(--app-radius-small);
  }
`;

const ZoomControls = styled.div`
  display: flex; align-items: center; gap: 12px; padding: 8px;
  border-radius: 999px; background: var(--app-bg-elevated); color: var(--app-text);
  button { width: 32px; height: 32px; padding: 0; display: grid; place-items: center;
    border: 0; border-radius: 50%; background: var(--app-hover-bg, var(--semi-color-fill-1)); color: inherit; cursor: pointer; }
  button:disabled { opacity: 0.4; cursor: default; }
  button svg, button svg * { color: inherit; }
  span { min-width: 48px; text-align: center; color: inherit; font-size: 12px; font-variant-numeric: tabular-nums; }
`;

export default function AgentAttachmentPreview({ attachment, scope, sessionId, onClose, pointerPlan }: {
  attachment: AgentAttachment;
  scope: AgentAttachmentScope;
  sessionId?: string;
  onClose: () => void;
  pointerPlan?: AgentComputerPointerPlan;
}) {
  const { locale, t } = useI18n();
  const workspaceActive = React.useContext(WorkspaceVisibilityContext);
  const appearance = React.useContext(AppearanceViewContext);
  const visibleRef = React.useRef(workspaceActive);
  visibleRef.current = workspaceActive;
  const planKey = pointerPlan?.attachmentId === attachment.id ? JSON.stringify(pointerPlan) : '';
  const accentColor = planKey ? resolveComputerPointerAccent(appearance?.colors['accent.default']) : undefined;
  const requestKey = JSON.stringify([attachment.id, attachment.thumbnail, scope.libraryId, scope.ownerScope.accountScope,
    scope.ownerScope.backendScope, sessionId, planKey, planKey ? accentColor : null, workspaceActive]);
  const [image, setImage] = React.useState<{ key: string; src: string }>({ key: '', src: '' });
  const src = image.key === requestKey ? image.src : attachment.thumbnail || '';
  const [loadFailed, setLoadFailed] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const { libraryId, ownerScope } = scope;
  React.useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setImage({ key: requestKey, src: attachment.thumbnail || '' }); setLoadFailed(false); setLoading(true);
    if (!workspaceActive) return () => { active = false; controller.abort(); };
    void previewAgentAttachment({ id: attachment.id, libraryId, ownerScope, sessionId }).then(async url => {
      if (!active) return;
      setImage({ key: requestKey, src: url });
      if (planKey) {
        const plan = JSON.parse(planKey) as AgentComputerPointerPlan;
        const marked = await createAgentComputerPointerPreview(url, plan, controller.signal, accentColor).catch(() => url);
        if (active) setImage({ key: requestKey, src: marked });
      }
    }).catch(() => { if (active) setLoadFailed(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [attachment.id, attachment.thumbnail, libraryId, ownerScope, sessionId, planKey, requestKey, workspaceActive, accentColor]);
  React.useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    return () => { if (visibleRef.current && previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);
  React.useEffect(() => {
    if (!workspaceActive) {
      onClose();
    }
  }, [onClose, workspaceActive]);
  return <><PreviewImageStyles /><ImagePreview visible={workspaceActive} src={src ? [src] : []} disableDownload closeOnEsc maskClosable
    previewCls="agent-attachment-preview"
    previewStyle={{ backgroundColor: 'rgba(0, 0, 0, 0.7)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)',
      WebkitAppRegion: 'no-drag' } as React.CSSProperties}
    getPopupContainer={getAppPopupContainer} onClose={onClose}
    onVisibleChange={visible => { if (!visible) onClose(); }}
    previewTitle={loadFailed ? t('agent.attachment.thumbnail') : loading ? t('agent.attachment.loading') : attachment.name}
    renderPreviewMenu={({ zoom = 100, min, max, onZoomIn, onZoomOut }) => <ZoomControls>
      <button type="button" aria-label={t('agent.attachment.zoomOutLabel')} title={t('agent.attachment.zoomOut')} disabled={zoom === min} onClick={onZoomOut}><Minus size={16} strokeWidth={1.25} /></button>
      <span>{getNumberFormatter(locale, { style: 'percent' }).format(zoom / 100)}</span>
      <button type="button" aria-label={t('agent.attachment.zoomInLabel')} title={t('agent.attachment.zoomIn')} disabled={zoom === max} onClick={onZoomIn}><Plus size={16} strokeWidth={1.25} /></button>
    </ZoomControls>} /></>;
}
