import styled from 'styled-components';
import { CompactSelect } from '@/components/ui/compact-select';
import OutlineIcon from '@/components/ui/outline-icon';
import type { OverlayStorageProvider } from '@/service/overlay/types';
import { useI18n } from '@/shared/i18n/react';
import { formatStorageProviderAlias } from './storage-provider-display';

const PROVIDER_STATUS_TEXT = {
  ok: 'upload.confirm.available',
  error: 'upload.confirm.unavailable',
  unknown: 'upload.confirm.unchecked',
  checking: 'upload.confirm.checking',
} as const;

const ProviderLabel = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  min-width: 0;

  .upload-provider-icon {
    display: inline-flex;
    color: var(--app-text-muted);
  }

  &[data-status='ok'] .upload-provider-icon {
    color: var(--app-success-text);
  }

  &[data-status='error'] .upload-provider-icon {
    color: var(--app-danger-text);
  }

  .upload-provider-name {
    color: var(--app-text);
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .upload-provider-status, .upload-provider-check {
    flex: none;
    color: var(--app-text-secondary);
  }

  .upload-provider-status {
    font-size: 11px;
    font-weight: 400;
  }

  .upload-provider-check {
    display: inline-flex;
    margin-left: auto;
    visibility: hidden;
    color: var(--app-accent);
  }

  [aria-selected='true'] & .upload-provider-check {
    visibility: visible;
  }
`;

function StorageProviderLabel({
  provider,
  defaultProvider,
  checking = false,
  showCheck = false,
  disabledReason,
}: {
  provider: OverlayStorageProvider;
  defaultProvider: string;
  checking?: boolean;
  showCheck?: boolean;
  disabledReason?: string;
}) {
  const { t } = useI18n();
  const status = checking ? 'checking' : provider.healthStatus ?? 'unknown';
  const alias = formatStorageProviderAlias(provider, defaultProvider, t);
  return (
    <ProviderLabel data-status={status}>
      <span className="upload-provider-icon"><OutlineIcon name="database" inheritColor /></span>
      <span className="upload-provider-name" title={alias}>{alias}</span>
      <span className="upload-provider-status">{disabledReason || t(PROVIDER_STATUS_TEXT[status])}</span>
      {showCheck && (
        <span className="upload-provider-check"><OutlineIcon name="confirm" variant="rounded" inheritColor /></span>
      )}
    </ProviderLabel>
  );
}

interface Props {
  labelId: string;
  position?: 'bottomRight' | 'topLeft';
  errorId?: string;
  placeholder?: string;
  value: string;
  providers: OverlayStorageProvider[];
  defaultProvider: string;
  disabled?: boolean;
  checking?: boolean;
  getDisabledReason?: (provider: OverlayStorageProvider) => string | undefined;
  onChange: (value: string) => void;
}

export function StorageProviderSelect({ labelId, errorId, value, providers, defaultProvider, placeholder, disabled, checking, onChange, position, getDisabledReason }: Props) {
  const { t } = useI18n();
  const selected = providers.find(provider => provider.alias === value);
  return <CompactSelect
    aria-labelledby={labelId}
    aria-errormessage={errorId}
    aria-invalid={Boolean(errorId)}
    value={value}
    disabled={disabled || providers.length === 0}
    placeholder={placeholder ?? t('upload.confirm.chooseBucket')}
    maxHeight={180}
    position={position}
    dropdownMatchSelectWidth={position ? false : undefined}
    // Semi defers controlled onChange until the popup finishes closing. Save can be pressed before then.
    onSelect={next => { if (typeof next === 'string') onChange(next); }}
    renderSelectedItem={() => selected && <StorageProviderLabel provider={selected} defaultProvider={defaultProvider} checking={checking} />}
    optionList={providers.map(provider => {
      const disabledReason = getDisabledReason?.(provider);
      return {
        key: provider.alias,
        value: provider.alias,
        disabled: Boolean(disabledReason),
        showTick: false,
        label: <StorageProviderLabel provider={provider} defaultProvider={defaultProvider} disabledReason={disabledReason} showCheck />,
      };
    })}
  />;
}
