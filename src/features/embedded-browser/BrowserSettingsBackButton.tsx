import React from 'react'
import { Button } from '@douyinfe/semi-ui'
import { CompactModal } from '@/components/ui/compact-modal'
import { useWorkspaceModalHost } from '@/components/ui/use-workspace-modal-host'
import OutlineIcon from '@/components/ui/outline-icon'
import { useI18n } from '@/shared/i18n/react'

type Props = {
  className: string
  dirty: boolean
  busy: boolean
  onSave: () => Promise<boolean>
  onBack: () => void
}

export default function BrowserSettingsBackButton({ className, dirty, busy, onSave, onBack }: Props) {
  const { t } = useI18n()
  const button = React.useRef<HTMLButtonElement>(null)
  const [asking, setAsking] = React.useState(false)
  const stay = () => { setAsking(false); button.current?.focus() }
  const host = useWorkspaceModalHost(asking, () => { if (!busy) stay() }, !busy, button.current?.ownerDocument)
  const save = async () => {
    if (await onSave()) onBack()
    else stay()
  }
  return <>
    <button ref={button} type="button" className={className} disabled={busy}
      aria-label={t('browser-settings.shared.back')} onClick={() => dirty ? setAsking(true) : onBack()}>
      <OutlineIcon name="back" inheritColor />
    </button>
    {asking && <CompactModal {...host} visible centered width={420} closable={!busy}
      closeIcon={<OutlineIcon name="close" variant="rounded" inheritColor />}
      title={t('browser-settings.shared.unsaved')}
      maskClosable={false}
      footer={<>
        <Button disabled={busy} onClick={onBack}>{t('browser-settings.shared.discard')}</Button>
        <Button disabled={busy} onClick={stay}>{t('browser-settings.shared.keepEditing')}</Button>
        <Button theme="solid" loading={busy} disabled={busy} onClick={save}>{t('browser-settings.shared.saveBack')}</Button>
      </>}>
      {t('browser-settings.shared.leaveQuestion')}
    </CompactModal>}
  </>
}
