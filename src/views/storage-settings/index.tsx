import { getNumberFormatter, getTranslator, type MessageKey } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';
import { getCurrentAppLanguage } from '@/features/user/preferences/app-language';
import { localizeApiError } from '@/service/request/localize-api-error';
import React from 'react';
import styled, { createGlobalStyle } from 'styled-components';
import OpaquePageContainer from '@/components/OpaquePageContainer';
import { useNavigate } from 'react-router-dom';
import {
  Button,
  Empty,
  Input,
  InputNumber,
  Modal,
  Select,
  Switch,
  Table,
  Tag,
  Toast,
  Typography,
} from '@douyinfe/semi-ui';
import { IconChevronLeft, IconDelete, IconEdit, IconPlus, IconTick } from '@douyinfe/semi-icons';
import {
  addProvider,
  deleteProvider,
  fetchProviders,
  fetchRoutingRules,
  setDefault,
  testProvider,
  updateProvider,
  updateRoutingRules,
  type AddProviderPayload,
  type ProviderItem,
  type RoutingRule,
} from '@/features/storage-config/services/storage-config.api';
import { openCompactConfirm } from '@/components/ui/compact-confirm';

const PROVIDER_TYPES = [
  { value: 'minio', name: 'storage.provider.minio' },
  { value: 's3', name: 'storage.provider.s3' },
  { value: 'oss', name: 'storage.provider.oss' },
  { value: 'cos', name: 'storage.provider.cos' },
] as const satisfies ReadonlyArray<{ value: string; name: MessageKey }>;

interface ProviderFormState {
  alias: string;
  type: string;
  endpoint: string;
  publicEndpoint: string;
  accessKey: string;
  secretKey: string;
  useSSL: boolean;
  bucket: string;
  region: string;
  label: string;
}

const DEFAULT_PROVIDER_FORM: ProviderFormState = {
  alias: '',
  type: 'minio',
  endpoint: '',
  publicEndpoint: '',
  accessKey: '',
  secretKey: '',
  useSSL: false,
  bucket: '',
  region: '',
  label: '',
};

interface RuleFormState {
  name: string;
  targetProvider: string;
  minFileSizeBytes: number;
  maxFileSizeBytes: number;
  extensions: string;
  mimePrefixes: string;
}

const DEFAULT_RULE_FORM: RuleFormState = {
  name: '',
  targetProvider: '',
  minFileSizeBytes: 0,
  maxFileSizeBytes: 0,
  extensions: '',
  mimePrefixes: '',
};

const Wrapper = styled.div<{ $embedded?: boolean }>`
  padding: ${({ $embedded }) => ($embedded ? '0' : '28px 32px 24px')};
  max-width: ${({ $embedded }) => ($embedded ? 'none' : '900px')};
  margin: 0 auto;
  width: 100%;
  color: var(--semi-color-text-0);
  -webkit-app-region: ${({ $embedded }) => ($embedded ? 'no-drag' : 'drag')};

  & > * {
    -webkit-app-region: no-drag;
  }

  .header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 11px;
    margin-bottom: 6px;
  }

  .header-left {
    display: flex;
    align-items: center;
    gap: 11px;
  }

  .page-back-button {
    flex-shrink: 0;
    width: 28px;
    height: 28px;
    min-width: 28px;
    padding: 0;
    border-radius: 7px;
  }

  .page-title {
    margin: 0;
    font-size: 23px;
    font-weight: 700;
    line-height: 1.15;
  }

  .subtitle {
    margin: 0 0 16px 39px;
    color: var(--semi-color-text-2);
    font-size: 11px;
    line-height: 1.55;
  }

  .toolbar {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 11px;
  }

  .toolbar-btn {
    min-height: 30px;
    padding: 0 12px;
    font-size: 11px;
    font-weight: 600;
    border-radius: 6px;
    border: 1px solid var(--semi-color-border);
    color: var(--semi-color-text-0);
    background: var(--semi-color-bg-0);
  }

  .toolbar-btn:hover {
    background: var(--semi-color-bg-0);
    border-color: var(--semi-color-primary);
    color: var(--semi-color-primary);
  }

  .section {
    margin-top: 14px;
    padding: 10px 10px 4px;
    border: 1px solid var(--semi-color-border);
    border-radius: 8px;
    background: color-mix(in srgb, var(--semi-color-bg-0) 96%, transparent);
  }

  .section-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 9px;
  }

  .section-heading {
    margin: 0;
    font-size: 16px;
    line-height: 1.25;
    font-weight: 700;
  }

  .form-grid {
    display: grid;
    gap: 10px;
  }

  .form-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .form-field {
    display: grid;
    gap: 5px;
  }

  .form-label {
    color: var(--semi-color-text-1);
    font-size: 11px;
    line-height: 15px;
  }

  .cell-ellipsis {
    display: block;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .row-actions {
    display: inline-flex;
    gap: 5px;
    flex-wrap: wrap;
  }

  .semi-table {
    font-size: 10px;
  }

  .semi-table-container {
    overflow: hidden;
  }

  .semi-table-thead > .semi-table-row > .semi-table-row-head,
  .semi-table-tbody > .semi-table-row > .semi-table-row-cell {
    padding: 8px 9px;
  }

  .semi-table-thead > .semi-table-row > .semi-table-row-head {
    font-size: 10px;
    font-weight: 600;
  }

  .semi-button {
    height: 25px;
    min-height: 25px;
    padding: 0 7px;
    border-radius: 6px;
    font-size: 10px;
    font-weight: 600;
  }

  .semi-button .semi-icon {
    font-size: 12px;
  }

  .semi-tag {
    font-size: 10px;
    line-height: 16px;
  }

  .semi-empty-description {
    font-size: 11px;
  }
`;

const StorageSettingsCompactModalStyle = createGlobalStyle`
  .storage-settings-compact-modal {
    width: 420px !important;
  }

  .storage-settings-compact-modal .semi-modal-content {
    overflow: hidden;
    border: 1px solid var(--app-border-strong);
    border-radius: 8px;
    background: var(--app-bg-elevated);
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.28), var(--app-shadow);
  }

  .storage-settings-compact-modal .semi-modal-header {
    margin: 0;
    padding: 13px 16px 8px !important;
  }

  .storage-settings-compact-modal .semi-modal-title {
    font-size: 14px;
    line-height: 1.35;
    font-weight: 700;
  }

  .storage-settings-compact-modal .semi-modal-body {
    padding: 0 16px 13px !important;
    font-size: 12px;
    line-height: 1.55;
    color: var(--semi-color-text-1);
  }

  .storage-settings-compact-modal .semi-modal-footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin: 0;
    padding: 0 16px 16px !important;
  }

  .storage-settings-compact-modal .semi-button {
    height: 28px;
    min-width: 56px;
    padding: 0 10px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
  }

  .storage-settings-compact-modal .semi-input-wrapper,
  .storage-settings-compact-modal .semi-input,
  .storage-settings-compact-modal .semi-select,
  .storage-settings-compact-modal .semi-select-selection,
  .storage-settings-compact-modal .semi-input-number,
  .storage-settings-compact-modal textarea {
    font-size: 12px;
  }

  .storage-settings-compact-modal .semi-input-wrapper,
  .storage-settings-compact-modal .semi-select,
  .storage-settings-compact-modal .semi-input-number {
    height: 28px;
    min-height: 28px;
  }

  .storage-settings-compact-modal .semi-select {
    max-height: 28px !important;
    overflow: hidden !important;
  }

  .storage-settings-compact-modal .semi-select::-webkit-scrollbar {
    display: none;
    width: 0;
    height: 0;
  }

  .storage-settings-compact-modal .semi-select-selection {
    height: 28px;
    min-height: 28px;
    max-height: 28px;
    align-items: center;
    overflow: hidden !important;
    padding-top: 0;
    padding-bottom: 0;
  }

  .storage-settings-compact-modal .semi-select-selection-placeholder,
  .storage-settings-compact-modal .semi-select-selection-rendered,
  .storage-settings-compact-modal .semi-select-selection-text,
  .storage-settings-compact-modal .semi-select-selection span {
    overflow: hidden !important;
  }

  .storage-settings-compact-modal .semi-select-selection-text {
    max-height: none !important;
    line-height: 28px;
    white-space: nowrap;
  }

  .storage-settings-compact-modal .semi-select-selection-text::-webkit-scrollbar {
    display: none;
  }

  .storage-settings-compact-modal .semi-select-arrow {
    align-self: center;
  }
`;

function validateProviderForm(form: ProviderFormState, isEditing: boolean): MessageKey | null {
  if (!isEditing && !form.alias.trim()) return 'storage.provider.aliasRequired';
  if (!form.type.trim()) return 'storage.provider.typeRequired';
  if (!form.endpoint.trim()) return 'storage.provider.endpointRequired';
  if (!form.bucket.trim()) return 'storage.provider.bucketRequired';
  return null;
}

function validateRuleForm(form: RuleFormState): MessageKey | null {
  if (!form.targetProvider.trim()) return 'storage.provider.targetRequired';
  return null;
}

type StorageSettingsProps = {
  embedded?: boolean;
  onBack?: () => void;
};

const StorageSettings: React.FC<StorageSettingsProps> = ({
  embedded = false,
  onBack,
}) => {
  const { locale, t } = useI18n();
  const navigate = useNavigate();
  const providerTypeOptions = PROVIDER_TYPES.map(({ value, name }) => ({ key: value, value, label: t(name) }));
  const quantity = getNumberFormatter(locale);
  function formatFileSize(bytes: number) {
    if (bytes <= 0) return '-';
    if (bytes < 1024) return t('storage.size.bytes', { value: quantity.format(bytes) });
    const decimal = getNumberFormatter(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    if (bytes < 1024 ** 2) return t('storage.size.kilobytes', { value: decimal.format(bytes / 1024) });
    if (bytes < 1024 ** 3) return t('storage.size.megabytes', { value: decimal.format(bytes / 1024 ** 2) });
    return t('storage.size.gigabytes', { value: decimal.format(bytes / 1024 ** 3) });
  }
  const { Title } = Typography;
  const modalStyle = React.useMemo(
    () => ({ WebkitAppRegion: 'no-drag' } as unknown as React.CSSProperties),
    [],
  );

  const [loading, setLoading] = React.useState(false);
  const [providers, setProviders] = React.useState<ProviderItem[]>([]);
  const [defaultProvider, setDefaultProvider] = React.useState('');
  const [rules, setRules] = React.useState<RoutingRule[]>([]);
  const [testingAlias, setTestingAlias] = React.useState<string | null>(null);

  // Provider 编辑弹窗
  const [providerEditorVisible, setProviderEditorVisible] = React.useState(false);
  const [providerEditorSubmitting, setProviderEditorSubmitting] = React.useState(false);
  const [editingProviderAlias, setEditingProviderAlias] = React.useState<string | null>(null);
  const [providerForm, setProviderForm] = React.useState<ProviderFormState>(DEFAULT_PROVIDER_FORM);

  // 路由规则编辑弹窗
  const [ruleEditorVisible, setRuleEditorVisible] = React.useState(false);
  const [ruleEditorSubmitting, setRuleEditorSubmitting] = React.useState(false);
  const [editingRuleIndex, setEditingRuleIndex] = React.useState<number | null>(null);
  const [ruleForm, setRuleForm] = React.useState<RuleFormState>(DEFAULT_RULE_FORM);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    try {
      const [providerData, rulesData] = await Promise.all([
        fetchProviders(),
        fetchRoutingRules(),
      ]);
      setProviders(providerData.providers || []);
      setDefaultProvider(providerData.defaultProvider || '');
      setRules(rulesData || []);
    } catch (error: any) {
      const t = getTranslator(getCurrentAppLanguage());
      Toast.error(localizeApiError(error, t, t('storage.settings.loadFailed')));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  // --- Provider 操作 ---

  const openAddProvider = () => {
    setProviderForm(DEFAULT_PROVIDER_FORM);
    setEditingProviderAlias(null);
    setProviderEditorVisible(true);
  };

  const openEditProvider = (item: ProviderItem) => {
    setProviderForm({
      alias: item.alias,
      type: item.type,
      endpoint: item.endpoint,
      publicEndpoint: item.publicEndpoint || '',
      accessKey: '',
      secretKey: '',
      useSSL: item.useSSL,
      bucket: item.bucket,
      region: item.region,
      label: item.label,
    });
    setEditingProviderAlias(item.alias);
    setProviderEditorVisible(true);
  };

  const handleProviderSubmit = async () => {
    const isEditing = editingProviderAlias !== null;
    const error = validateProviderForm(providerForm, isEditing);
    if (error) {
      Toast.warning(t(error));
      return;
    }

    setProviderEditorSubmitting(true);
    try {
      if (isEditing) {
        await updateProvider(editingProviderAlias, {
          type: providerForm.type.trim(),
          endpoint: providerForm.endpoint.trim(),
          publicEndpoint: providerForm.publicEndpoint.trim(),
          accessKey: providerForm.accessKey.trim(),
          secretKey: providerForm.secretKey.trim(),
          useSSL: providerForm.useSSL,
          bucket: providerForm.bucket.trim(),
          region: providerForm.region.trim(),
          label: providerForm.label.trim(),
        });
        Toast.success(t('storage.provider.updated'));
      } else {
        const payload: AddProviderPayload = {
          alias: providerForm.alias.trim(),
          type: providerForm.type.trim(),
          endpoint: providerForm.endpoint.trim(),
          publicEndpoint: providerForm.publicEndpoint.trim(),
          accessKey: providerForm.accessKey.trim(),
          secretKey: providerForm.secretKey.trim(),
          useSSL: providerForm.useSSL,
          bucket: providerForm.bucket.trim(),
          region: providerForm.region.trim(),
          label: providerForm.label.trim(),
        };
        await addProvider(payload);
        Toast.success(t('storage.provider.added'));
      }
      setProviderEditorVisible(false);
      await loadData();
    } catch (error: any) {
      Toast.error(localizeApiError(error, t, t('storage.provider.failed')));
    } finally {
      setProviderEditorSubmitting(false);
    }
  };

  const handleDeleteProvider = (item: ProviderItem) => {
    if (item.alias === defaultProvider) {
      Toast.warning(t('storage.provider.defaultDeleteForbidden'));
      return;
    }
    openCompactConfirm({
      title: t('storage.provider.confirmDelete'),
      content: t('storage.provider.deleteImpact', { alias: item.alias }),
      okText: t('storage.action.delete'),
      cancelText: t('common.cancel'),
      okType: 'danger',
      onOk: async () => {
        try {
          await deleteProvider(item.alias);
          Toast.success(t('storage.provider.deleted'));
          await loadData();
        } catch (error: any) {
          Toast.error(localizeApiError(error, t, t('storage.provider.deleteFailed')));
        }
      },
    });
  };

  const handleSetDefault = async (alias: string) => {
    try {
      await setDefault(alias);
      setDefaultProvider(alias);
      Toast.success(t('storage.provider.defaultChanged', { alias }));
    } catch (error: any) {
      Toast.error(localizeApiError(error, t, t('storage.provider.defaultFailed')));
    }
  };

  const handleTestProvider = async (alias: string) => {
    setTestingAlias(alias);
    try {
      const result = await testProvider(alias);
      if (result.success) {
        Toast.success(t('storage.provider.testSucceeded', { alias }));
      } else {
        Toast.warning(t('storage.provider.testDiagnostic', { alias, message: result.message }));
      }
    } catch (error: any) {
      Toast.error(localizeApiError(error, t, t('storage.provider.testFailed')));
    } finally {
      setTestingAlias(null);
    }
  };

  // --- 路由规则操作 ---

  const openAddRule = () => {
    setRuleForm(DEFAULT_RULE_FORM);
    setEditingRuleIndex(null);
    setRuleEditorVisible(true);
  };

  const openEditRule = (index: number, rule: RoutingRule) => {
    setRuleForm({
      name: rule.name,
      targetProvider: rule.targetProvider,
      minFileSizeBytes: rule.conditions.minFileSizeBytes || 0,
      maxFileSizeBytes: rule.conditions.maxFileSizeBytes || 0,
      extensions: (rule.conditions.extensions || []).join(', '),
      mimePrefixes: (rule.conditions.mimePrefixes || []).join(', '),
    });
    setEditingRuleIndex(index);
    setRuleEditorVisible(true);
  };

  const handleRuleSubmit = async () => {
    const error = validateRuleForm(ruleForm);
    if (error) {
      Toast.warning(t(error));
      return;
    }

    const newRule: RoutingRule = {
      name: ruleForm.name.trim(),
      targetProvider: ruleForm.targetProvider.trim(),
      conditions: {
        minFileSizeBytes: ruleForm.minFileSizeBytes || 0,
        maxFileSizeBytes: ruleForm.maxFileSizeBytes || 0,
        extensions: ruleForm.extensions
          .split(',')
          .map(s => s.trim())
          .filter(Boolean),
        mimePrefixes: ruleForm.mimePrefixes
          .split(',')
          .map(s => s.trim())
          .filter(Boolean),
      },
    };

    const nextRules = [...rules];
    if (editingRuleIndex !== null) {
      nextRules[editingRuleIndex] = newRule;
    } else {
      nextRules.push(newRule);
    }

    setRuleEditorSubmitting(true);
    try {
      await updateRoutingRules(nextRules);
      Toast.success(editingRuleIndex !== null ? t('storage.rule.updated') : t('storage.rule.added'));
      setRuleEditorVisible(false);
      setRules(nextRules);
    } catch (error: any) {
      Toast.error(localizeApiError(error, t, t('storage.rule.failed')));
    } finally {
      setRuleEditorSubmitting(false);
    }
  };

  const handleDeleteRule = async (index: number) => {
    const nextRules = rules.filter((_, i) => i !== index);
    try {
      await updateRoutingRules(nextRules);
      Toast.success(t('storage.rule.deleted'));
      setRules(nextRules);
    } catch (error: any) {
      Toast.error(localizeApiError(error, t, t('storage.rule.deleteFailed')));
    }
  };

  const providerAliases = React.useMemo(
    () => providers.map(p => p.alias),
    [providers],
  );

  const modalBtnProps = React.useMemo(() => ({
    style: { minWidth: 56, height: 28, fontSize: 12, borderRadius: 6 },
  }), []);

  const content = (
    <>
      <StorageSettingsCompactModalStyle />
      <Wrapper $embedded={embedded}>
        <div className="header">
          <div className="header-left">
            <Button
              icon={<IconChevronLeft style={{ fontSize: 14 }} />}
              theme="borderless"
              onClick={() => {
                if (onBack) {
                  onBack();
                  return;
                }
                navigate(-1);
              }}
              className="page-back-button"
              aria-label={t('storage.page.back')}
            />
            <Title heading={2} className="page-title">
              {t('storage.page.title')}
            </Title>
          </div>
        </div>

        <div className="subtitle">
          {t('storage.page.description')}
        </div>

        {/* Provider 管理 */}
        <section className="section">
          <div className="section-title">
            <Title heading={5} className="section-heading">{t('storage.provider.heading')}</Title>
            <Button
              theme="borderless"
              icon={<IconPlus />}
              className="toolbar-btn"
              onClick={openAddProvider}
            >
              {t('storage.provider.add')}
            </Button>
          </div>
          <Table
            loading={loading}
            dataSource={providers}
            rowKey="alias"
            pagination={false}
            empty={<Empty description={t('storage.provider.empty')} />}
            columns={[
              {
                title: t('storage.column.alias'),
                dataIndex: 'alias',
                width: 112,
                render: (value: string) => (
                  <span className="cell-ellipsis">
                    <span>{value}</span>
                    {value === defaultProvider && (
                      <Tag color="blue" style={{ marginLeft: 6 }}>{t('storage.status.default')}</Tag>
                    )}
                  </span>
                ),
              },
              {
                title: t('storage.column.type'),
                dataIndex: 'type',
                width: 82,
                render: (value: string) => (
                  <Tag>{(providerTypeOptions.find(o => o.value === value)?.label) || value}</Tag>
                ),
              },
              {
                title: t('storage.column.endpoint'),
                dataIndex: 'endpoint',
                width: 150,
                render: (v: string) => <span className="cell-ellipsis">{v || '-'}</span>,
              },
              {
                title: t('storage.column.publicEndpoint'),
                dataIndex: 'publicEndpoint',
                width: 150,
                render: (v: string) => <span className="cell-ellipsis">{v || '-'}</span>,
              },
              {
                title: t('storage.column.bucket'),
                dataIndex: 'bucket',
                width: 100,
                render: (v: string) => <span className="cell-ellipsis">{v || '-'}</span>,
              },
              {
                title: t('storage.column.label'),
                dataIndex: 'label',
                width: 92,
                render: (v: string) => <span className="cell-ellipsis">{v || '-'}</span>,
              },
              {
                title: t('storage.column.actions'),
                width: 220,
                render: (_: unknown, record: ProviderItem) => (
                  <div className="row-actions">
                    <Button
                      theme="borderless"
                      icon={<IconEdit />}
                      onClick={() => openEditProvider(record)}
                    >
                      {t('storage.action.edit')}
                    </Button>
                    <Button
                      theme="borderless"
                      loading={testingAlias === record.alias}
                      onClick={() => { void handleTestProvider(record.alias); }}
                    >
                      {t('storage.action.test')}
                    </Button>
                    {record.alias !== defaultProvider && (
                      <Button
                        theme="borderless"
                        icon={<IconTick />}
                        onClick={() => { void handleSetDefault(record.alias); }}
                      >
                        {t('storage.action.setDefault')}
                      </Button>
                    )}
                    {record.alias !== defaultProvider && (
                      <Button
                        theme="borderless"
                        type="danger"
                        icon={<IconDelete />}
                        onClick={() => handleDeleteProvider(record)}
                      >
                        {t('storage.action.delete')}
                      </Button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        </section>

        {/* 路由规则 */}
        <section className="section">
          <div className="section-title">
            <Title heading={5} className="section-heading">{t('storage.rule.heading')}</Title>
            <Button
              theme="borderless"
              icon={<IconPlus />}
              className="toolbar-btn"
              onClick={openAddRule}
            >
              {t('storage.rule.add')}
            </Button>
          </div>
          <Table
            dataSource={rules.map((rule, index) => ({ ...rule, _index: index }))}
            rowKey="_index"
            pagination={false}
            empty={<Empty description={t('storage.rule.empty')} />}
            columns={[
              { title: t('storage.column.priority'), dataIndex: '_index', width: 58, render: (v: number) => quantity.format(v + 1) },
              {
                title: t('storage.column.ruleName'),
                dataIndex: 'name',
                width: 120,
                render: (v: string) => <span className="cell-ellipsis">{v || '-'}</span>,
              },
              {
                title: t('storage.column.target'),
                dataIndex: 'targetProvider',
                width: 118,
                render: (v: string) => <span className="cell-ellipsis">{v || '-'}</span>,
              },
              {
                title: t('storage.column.size'),
                width: 150,
                render: (_: unknown, record: RoutingRule) => {
                  const min = record.conditions.minFileSizeBytes;
                  const max = record.conditions.maxFileSizeBytes;
                  if (!min && !max) return '-';
                  return <span className="cell-ellipsis">{t('storage.size.range', { min: formatFileSize(min), max: max ? formatFileSize(max) : t('storage.size.unlimited') })}</span>;
                },
              },
              {
                title: t('storage.column.extension'),
                width: 118,
                render: (_: unknown, record: RoutingRule) =>
                  <span className="cell-ellipsis">{(record.conditions.extensions || []).join(', ') || '-'}</span>,
              },
              {
                title: t('storage.column.mime'),
                width: 118,
                render: (_: unknown, record: RoutingRule) =>
                  <span className="cell-ellipsis">{(record.conditions.mimePrefixes || []).join(', ') || '-'}</span>,
              },
              {
                title: t('storage.column.actions'),
                width: 132,
                render: (_: unknown, record: any) => (
                  <div className="row-actions">
                    <Button
                      theme="borderless"
                      icon={<IconEdit />}
                      onClick={() => openEditRule(record._index, record)}
                    >
                      {t('storage.action.edit')}
                    </Button>
                    <Button
                      theme="borderless"
                      type="danger"
                      icon={<IconDelete />}
                      onClick={() => { void handleDeleteRule(record._index); }}
                    >
                      {t('storage.action.delete')}
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        </section>

        {/* Provider 编辑弹窗 */}
        <Modal
          title={editingProviderAlias ? t('storage.provider.edit') : t('storage.provider.add')}
          visible={providerEditorVisible}
          okText={editingProviderAlias ? t('storage.action.save') : t('storage.action.add')}
          cancelText={t('common.cancel')}
          onCancel={() => setProviderEditorVisible(false)}
          onOk={handleProviderSubmit}
          confirmLoading={providerEditorSubmitting}
          width={420}
          className="storage-settings-compact-modal"
          style={modalStyle}
          okButtonProps={modalBtnProps}
          cancelButtonProps={modalBtnProps}
        >
          <div className="form-grid">
            {!editingProviderAlias && (
              <div className="form-field">
                <span className="form-label">{t('storage.form.uniqueAlias')}</span>
                <Input
                  aria-label={t('storage.form.uniqueAlias')}
                  value={providerForm.alias}
                  onChange={(v) => setProviderForm(prev => ({ ...prev, alias: v }))}
                  placeholder={t('storage.placeholder.alias')}
                />
              </div>
            )}
            <div className="form-row">
              <div className="form-field">
                <span className="form-label">{t('storage.column.type')}</span>
                <Select
                  aria-label={t('storage.column.type')}
                  value={providerForm.type}
                  optionList={providerTypeOptions}
                  onChange={(v) => setProviderForm(prev => ({ ...prev, type: String(v) }))}
                />
              </div>
              <div className="form-field">
                <span className="form-label">{t('storage.form.label')}</span>
                <Input
                  aria-label={t('storage.form.label')}
                  value={providerForm.label}
                  onChange={(v) => setProviderForm(prev => ({ ...prev, label: v }))}
                  placeholder={t('storage.placeholder.label')}
                />
              </div>
            </div>
            <div className="form-field">
              <span className="form-label">{t('storage.form.endpoint')}</span>
              <Input
                aria-label={t('storage.form.endpoint')}
                value={providerForm.endpoint}
                onChange={(v) => setProviderForm(prev => ({ ...prev, endpoint: v }))}
                placeholder={t('storage.placeholder.endpoint')}
              />
            </div>
            <div className="form-field">
              <span className="form-label">{t('storage.form.publicEndpoint')}</span>
              <Input
                aria-label={t('storage.form.publicEndpoint')}
                value={providerForm.publicEndpoint}
                onChange={(v) => setProviderForm(prev => ({ ...prev, publicEndpoint: v }))}
                placeholder={t('storage.placeholder.publicEndpoint')}
              />
            </div>
            <div className="form-row">
              <div className="form-field">
                <span className="form-label">{t('storage.form.accessKey')}</span>
                <Input
                  aria-label={t('storage.form.accessKey')}
                  value={providerForm.accessKey}
                  onChange={(v) => setProviderForm(prev => ({ ...prev, accessKey: v }))}
                  placeholder={editingProviderAlias ? t('storage.placeholder.leaveBlank') : ''}
                />
              </div>
              <div className="form-field">
                <span className="form-label">{t('storage.form.secretKey')}</span>
                <Input
                  type="password"
                  aria-label={t('storage.form.secretKey')}
                  value={providerForm.secretKey}
                  onChange={(v) => setProviderForm(prev => ({ ...prev, secretKey: v }))}
                  placeholder={editingProviderAlias ? t('storage.placeholder.leaveBlank') : ''}
                />
              </div>
            </div>
            <div className="form-row">
              <div className="form-field">
                <span className="form-label">{t('storage.form.bucket')}</span>
                <Input
                  aria-label={t('storage.form.bucket')}
                  value={providerForm.bucket}
                  onChange={(v) => setProviderForm(prev => ({ ...prev, bucket: v }))}
                  placeholder={t('storage.placeholder.bucket')}
                />
              </div>
              <div className="form-field">
                <span className="form-label">{t('storage.form.region')}</span>
                <Input
                  aria-label={t('storage.form.region')}
                  value={providerForm.region}
                  onChange={(v) => setProviderForm(prev => ({ ...prev, region: v }))}
                  placeholder={t('storage.placeholder.optional')}
                />
              </div>
            </div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
              <span>{t('storage.form.ssl')}</span>
              <Switch
                aria-label={t('storage.form.ssl')}
                checked={providerForm.useSSL}
                onChange={(checked) => setProviderForm(prev => ({ ...prev, useSSL: checked }))}
              />
            </div>
          </div>
        </Modal>

        {/* 路由规则编辑弹窗 */}
        <Modal
          title={editingRuleIndex !== null ? t('storage.rule.edit') : t('storage.rule.add')}
          visible={ruleEditorVisible}
          okText={editingRuleIndex !== null ? t('storage.action.save') : t('storage.action.add')}
          cancelText={t('common.cancel')}
          onCancel={() => setRuleEditorVisible(false)}
          onOk={handleRuleSubmit}
          confirmLoading={ruleEditorSubmitting}
          width={420}
          className="storage-settings-compact-modal"
          style={modalStyle}
          okButtonProps={modalBtnProps}
          cancelButtonProps={modalBtnProps}
        >
          <div className="form-grid">
            <div className="form-field">
              <span className="form-label">{t('storage.form.ruleName')}</span>
              <Input
                aria-label={t('storage.form.ruleName')}
                value={ruleForm.name}
                onChange={(v) => setRuleForm(prev => ({ ...prev, name: v }))}
                placeholder={t('storage.placeholder.ruleName')}
              />
            </div>
            <div className="form-field">
              <span className="form-label">{t('storage.column.target')}</span>
              <Select
                aria-label={t('storage.column.target')}
                value={ruleForm.targetProvider}
                onChange={(v) => setRuleForm(prev => ({ ...prev, targetProvider: String(v) }))}
                placeholder={t('storage.placeholder.target')}
              >
                {providerAliases.map(alias => (
                  <Select.Option key={alias} value={alias}>{alias}</Select.Option>
                ))}
              </Select>
            </div>
            <div className="form-row">
              <div className="form-field">
                <span className="form-label">{t('storage.form.minSize')}</span>
                <InputNumber
                  aria-label={t('storage.form.minSize')}
                  value={ruleForm.minFileSizeBytes}
                  onNumberChange={(v) => setRuleForm(prev => ({ ...prev, minFileSizeBytes: Number(v || 0) }))}
                  min={0}
                  placeholder={t('storage.placeholder.noLimit')}
                />
              </div>
              <div className="form-field">
                <span className="form-label">{t('storage.form.maxSize')}</span>
                <InputNumber
                  aria-label={t('storage.form.maxSize')}
                  value={ruleForm.maxFileSizeBytes}
                  onNumberChange={(v) => setRuleForm(prev => ({ ...prev, maxFileSizeBytes: Number(v || 0) }))}
                  min={0}
                  placeholder={t('storage.placeholder.noLimit')}
                />
              </div>
            </div>
            <div className="form-field">
              <span className="form-label">{t('storage.form.extension')}</span>
              <Input
                aria-label={t('storage.form.extension')}
                value={ruleForm.extensions}
                onChange={(v) => setRuleForm(prev => ({ ...prev, extensions: v }))}
                placeholder={t('storage.placeholder.extension')}
              />
            </div>
            <div className="form-field">
              <span className="form-label">{t('storage.form.mime')}</span>
              <Input
                aria-label={t('storage.form.mime')}
                value={ruleForm.mimePrefixes}
                onChange={(v) => setRuleForm(prev => ({ ...prev, mimePrefixes: v }))}
                placeholder={t('storage.placeholder.mime')}
              />
            </div>
          </div>
        </Modal>
      </Wrapper>
    </>
  );

  return embedded ? content : <OpaquePageContainer>{content}</OpaquePageContainer>;
};

export default StorageSettings;
