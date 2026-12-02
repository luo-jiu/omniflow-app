import { IconSend, IconStop } from '@douyinfe/semi-icons';
import OutlineIcon from '@/components/ui/outline-icon';
import { useI18n } from '@/shared/i18n/react';

export default function AgentSubmitButton({ streaming, busy, canSubmit, onStop, resumable = false, canResume = false, onResume }: {
  streaming: boolean;
  busy: boolean;
  canSubmit: boolean;
  onStop: () => void;
  resumable?: boolean;
  canResume?: boolean;
  onResume?: () => void;
}) {
  const { t } = useI18n();
  const continuing = !streaming && resumable;
  return <button
    aria-label={streaming ? t('agent.submit.stopLabel') : continuing ? t('agent.submit.resumeLabel') : t('agent.submit.sendLabel')}
    className={`agent-submit ${streaming ? 'stop' : ''}`}
    disabled={streaming ? false : busy || !(continuing ? canResume : canSubmit)}
    onClick={streaming || continuing ? event => {
      // A fast terminal event can turn this into a submit button before the
      // browser runs its default action for the same click.
      event.preventDefault();
      if (streaming) onStop();
      else onResume?.();
    } : undefined}
    title={streaming ? t('agent.submit.stop') : busy ? t('agent.submit.loading') : continuing ? t('agent.submit.resume') : t('agent.submit.send')}
    type={streaming || continuing ? 'button' : 'submit'}
  >
    {streaming ? <IconStop aria-hidden="true" /> : continuing
      ? <OutlineIcon name="play" /> : <IconSend aria-hidden="true" />}
  </button>;
}
