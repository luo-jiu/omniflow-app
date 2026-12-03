import React from 'react';
import styled, { createGlobalStyle } from 'styled-components';
import OpaquePageContainer from '@/components/OpaquePageContainer';
import { useNavigate } from 'react-router-dom';
import { Button, Empty, Input, Modal, Table, Toast, Typography } from '@douyinfe/semi-ui';
import OutlineIcon from '@/components/ui/outline-icon';
import {
  createBrowserFileMapping,
  deleteBrowserFileMapping,
  fetchBrowserFileMappings,
  updateBrowserFileMapping,
  type BrowserFileMappingItem,
} from '@/features/browser-file-mappings/services/browser-file-mapping.api';
import { CompactModal } from '@/components/ui/compact-modal';
import { localizeApiError } from '@/service/request/localize-api-error';
import { getDateTimeFormatter, type MessageKey } from '@/shared/i18n';
import { useI18n } from '@/shared/i18n/react';

interface FormState {
  id?: number;
  fileExt: string;
  siteUrl: string;
}

const DEFAULT_FORM_STATE: FormState = {
  fileExt: '',
  siteUrl: '',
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
    gap: 11px;
    margin-bottom: 6px;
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

  .toolbar-search {
    width: 260px;
  }

  .toolbar-search .semi-input-wrapper,
  .toolbar-search .semi-input {
    font-size: 11px;
  }

  .toolbar-search .semi-input-wrapper {
    min-height: 30px;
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

  .suffix-chip {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 42px;
    height: 22px;
    padding: 0 8px;
    border-radius: 6px;
    background: var(--semi-color-fill-0);
    color: var(--semi-color-text-0);
    font-size: 10px;
    font-weight: 600;
  }

  .site-link {
    display: inline-block;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--semi-color-text-0);
    text-decoration: none;
    font-size: 10px;
  }

  .site-link:hover {
    color: var(--semi-color-primary);
  }

  .row-actions {
    display: inline-flex;
    gap: 5px;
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

  .semi-empty-description {
    font-size: 11px;
  }
`;

const BrowserFileMappingsCompactModalStyle = createGlobalStyle`
  .browser-file-mapping-compact-modal {
    width: 380px !important;
  }

  .browser-file-mapping-compact-modal .semi-modal-content {
    overflow: hidden;
    border: 1px solid var(--app-border-strong);
    border-radius: 8px;
    background: var(--app-bg-elevated);
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.28), var(--app-shadow);
  }

  .browser-file-mapping-compact-modal .semi-modal-header {
    margin: 0;
    padding: 13px 16px 8px !important;
  }

  .browser-file-mapping-compact-modal .semi-modal-title {
    font-size: 14px;
    line-height: 1.35;
    font-weight: 700;
  }

  .browser-file-mapping-compact-modal .semi-modal-body {
    padding: 0 16px 13px !important;
    font-size: 12px;
    line-height: 1.55;
    color: var(--semi-color-text-1);
  }

  .browser-file-mapping-compact-modal .editor-field {
    display: grid;
    gap: 5px;
    margin-bottom: 10px;
  }

  .browser-file-mapping-compact-modal .editor-label {
    font-size: 11px;
    line-height: 15px;
    color: var(--semi-color-text-1);
  }

  .browser-file-mapping-compact-modal .editor-suffix-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .browser-file-mapping-compact-modal .editor-suffix-prefix {
    width: 26px;
    height: 28px;
    border-radius: 6px;
    border: 1px solid var(--semi-color-border);
    background: var(--semi-color-fill-0);
    color: var(--semi-color-text-1);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    flex-shrink: 0;
  }

  .browser-file-mapping-compact-modal .editor-suffix-row .semi-input-wrapper {
    flex: 1;
    min-width: 0;
  }

  .browser-file-mapping-compact-modal .semi-modal-footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin: 0;
    padding: 0 16px 16px !important;
  }

  .browser-file-mapping-compact-modal .semi-button {
    height: 28px;
    min-width: 56px;
    padding: 0 10px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
  }

  .browser-file-mapping-compact-modal .semi-input-wrapper,
  .browser-file-mapping-compact-modal .semi-input {
    height: 28px;
    min-height: 28px;
    font-size: 12px;
  }
`;

function normalizeFileExt(raw: string): string {
  return String(raw || '').trim().replace(/^\.+/, '').toLowerCase();
}

function normalizeSiteUrl(raw: string): string {
  return String(raw || '').trim();
}

function validateForm(form: FormState): MessageKey | null {
  const fileExt = normalizeFileExt(form.fileExt);
  if (!fileExt) {
    return 'browser.mapping.extensionRequired';
  }
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(fileExt)) {
    return 'browser.mapping.extensionInvalid';
  }

  const siteUrl = normalizeSiteUrl(form.siteUrl);
  if (!siteUrl) {
    return 'browser.mapping.urlRequired';
  }
  try {
    const parsed = new URL(siteUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return 'browser.mapping.protocolInvalid';
    }
  } catch {
    return 'browser.mapping.urlInvalid';
  }
  return null;
}

function formatDateTime(formatter: Intl.DateTimeFormat, value?: string | null): string {
  if (!value) {
    return '-';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return formatter.format(date);
}

type BrowserFileMappingsPageProps = {
  embedded?: boolean;
  onBack?: () => void;
};

const BrowserFileMappingsPage: React.FC<BrowserFileMappingsPageProps> = ({
  embedded = false,
  onBack,
}) => {
  const { locale, t } = useI18n();
  const translate = React.useRef(t);
  translate.current = t;
  const formatter = getDateTimeFormatter(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const extensionId = React.useId();
  const websiteId = React.useId();
  const navigate = useNavigate();
  const { Title } = Typography;

  const [loading, setLoading] = React.useState(false);
  const [searchKeyword, setSearchKeyword] = React.useState('');
  const [items, setItems] = React.useState<BrowserFileMappingItem[]>([]);
  const [editorVisible, setEditorVisible] = React.useState(false);
  const [editorSubmitting, setEditorSubmitting] = React.useState(false);
  const [form, setForm] = React.useState<FormState>(DEFAULT_FORM_STATE);
  const [deleteTarget, setDeleteTarget] = React.useState<BrowserFileMappingItem | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const loadList = React.useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchBrowserFileMappings();
      setItems(list);
    } catch (error) {
      const t = translate.current;
      Toast.error(localizeApiError(error, t, t('browser.mapping.loadFailed')));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadList();
  }, [loadList]);

  const filteredItems = React.useMemo(() => {
    const keyword = searchKeyword.trim().toLowerCase();
    if (!keyword) {
      return items;
    }
    return items.filter((item) => (
      String(item.fileExt || '').toLowerCase().includes(keyword)
      || String(item.siteUrl || '').toLowerCase().includes(keyword)
    ));
  }, [items, searchKeyword]);

  const openCreate = React.useCallback(() => {
    setForm(DEFAULT_FORM_STATE);
    setEditorVisible(true);
  }, []);

  const openEdit = React.useCallback((item: BrowserFileMappingItem) => {
    setForm({
      id: item.id,
      fileExt: item.fileExt,
      siteUrl: item.siteUrl,
    });
    setEditorVisible(true);
  }, []);

  const handleSubmit = React.useCallback(async () => {
    if (editorSubmitting) return;
    const validationKey = validateForm(form);
    if (validationKey) {
      Toast.warning(translate.current(validationKey));
      return;
    }

    const payload = {
      fileExt: normalizeFileExt(form.fileExt),
      siteUrl: normalizeSiteUrl(form.siteUrl),
    };

    setEditorSubmitting(true);
    try {
      if (form.id) {
        await updateBrowserFileMapping(form.id, payload);
        Toast.success(translate.current('browser.mapping.updatedSuccess'));
      } else {
        await createBrowserFileMapping(payload);
        Toast.success(translate.current('browser.mapping.createdSuccess'));
      }
      setEditorVisible(false);
      await loadList();
    } catch (error) {
      const t = translate.current;
      Toast.error(localizeApiError(error, t, t('browser.mapping.saveFailed')));
    } finally {
      setEditorSubmitting(false);
    }
  }, [editorSubmitting, form, loadList]);

  async function handleDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteBrowserFileMapping(deleteTarget.id);
      Toast.success(translate.current('browser.mapping.deletedSuccess'));
      await loadList();
    } catch (error) {
      const t = translate.current;
      Toast.error(localizeApiError(error, t, t('browser.mapping.deleteFailed')));
    } finally {
      setDeleteTarget(null);
      setDeleting(false);
    }
  }

  const content = (
    <>
      <BrowserFileMappingsCompactModalStyle />
      <Wrapper $embedded={embedded}>
        <div className="header">
          <Button
            icon={<OutlineIcon name="back" inheritColor />}
            theme="borderless"
            onClick={() => {
              if (onBack) {
                onBack();
                return;
              }
              navigate(-1);
            }}
            className="page-back-button"
            aria-label={t('browser.mapping.back')}
          />
          <Title heading={2} className="page-title">
            {t('shell.settings.browserMapping')}
          </Title>
        </div>

      <div className="subtitle">
        {t('browser.mapping.description')}
      </div>

      <div className="toolbar">
        <Input
          value={searchKeyword}
          onChange={setSearchKeyword}
          placeholder={t('browser.mapping.search')}
          aria-label={t('browser.mapping.search')}
          showClear
          clearIcon={<OutlineIcon name="close" variant="rounded" inheritColor />}
          className="toolbar-search"
        />
        <Button theme="borderless" className="toolbar-btn" onClick={openCreate}>
          {t('browser.mapping.create')}
        </Button>
      </div>

      <section className="section">
        <Table
          dataSource={filteredItems}
          rowKey="id"
          pagination={false}
          loading={loading}
          empty={<Empty description={t(items.length ? 'browser.mapping.searchEmpty' : 'browser.mapping.empty')} />}
          columns={[
            {
              title: t('browser.mapping.extension'),
              dataIndex: 'fileExt',
              width: 88,
              render: (value: string) => <span className="suffix-chip">{`.${value}`}</span>,
            },
            {
              title: t('browser.mapping.website'),
              dataIndex: 'siteUrl',
              render: (value: string) => (
                <a
                  className="site-link"
                  href={value}
                  target="_blank"
                  rel="noreferrer"
                  title={value}
                >
                  {value}
                </a>
              ),
            },
            {
              title: t('browser.mapping.updated'),
              dataIndex: 'updatedAt',
              width: 156,
              render: (value: string | null | undefined) => formatDateTime(formatter, value),
            },
            {
              title: t('browser.mapping.actions'),
              key: 'actions',
              width: 92,
              render: (_: unknown, record: BrowserFileMappingItem) => (
                <div className="row-actions">
                  <Button
                    theme="borderless"
                    icon={<OutlineIcon name="pencil" variant="rounded" inheritColor />}
                    aria-label={t('browser.mapping.editExtension', { extension: record.fileExt })}
                    onClick={() => openEdit(record)}
                  />
                  <Button
                    theme="borderless"
                    type="danger"
                    icon={<OutlineIcon name="trash" variant="rounded" inheritColor />}
                    aria-label={t('browser.mapping.deleteExtension', { extension: record.fileExt })}
                    onClick={() => setDeleteTarget(record)}
                  />
                </div>
              ),
            },
          ]}
        />
      </section>

      <Modal
        closeIcon={<OutlineIcon name="close" variant="rounded" inheritColor />}
        title={t(form.id ? 'browser.mapping.edit' : 'browser.mapping.create')}
        visible={editorVisible}
        onCancel={() => {
          if (editorSubmitting) {
            return;
          }
          setEditorVisible(false);
        }}
        onOk={() => {
          void handleSubmit();
        }}
        okText={t(form.id ? 'browser.mapping.save' : 'browser.mapping.submitCreate')}
        cancelText={t('common.cancel')}
        confirmLoading={editorSubmitting}
        width={380}
        className="browser-file-mapping-compact-modal"
        okButtonProps={{
          style: {
            minWidth: 56,
            height: 28,
            fontSize: 12,
            borderRadius: 6,
          },
        }}
        cancelButtonProps={{
          style: {
            minWidth: 56,
            height: 28,
            fontSize: 12,
            borderRadius: 6,
          },
        }}
      >
        <div className="editor-field">
          <label className="editor-label" htmlFor={extensionId}>{t('browser.mapping.extensionInput')}</label>
          <div className="editor-suffix-row">
            <span className="editor-suffix-prefix" aria-hidden="true">.</span>
            <Input
              id={extensionId}
              value={form.fileExt}
              onChange={(value) => setForm((prev) => ({ ...prev, fileExt: value }))}
              placeholder={t('browser.mapping.extensionExample')}
              maxLength={64}
            />
          </div>
        </div>

        <div className="editor-field" style={{ marginBottom: 0 }}>
          <label className="editor-label" htmlFor={websiteId}>{t('browser.mapping.urlInput')}</label>
          <Input
            id={websiteId}
            value={form.siteUrl}
            onChange={(value) => setForm((prev) => ({ ...prev, siteUrl: value }))}
            placeholder="https://example.com"
            maxLength={2048}
          />
        </div>
      </Modal>
      <CompactModal
        closeIcon={<OutlineIcon name="close" variant="rounded" inheritColor />}
        visible={Boolean(deleteTarget)}
        className="app-compact-confirm"
        title={t('browser.mapping.confirmDelete')}
        onCancel={() => { if (!deleting) setDeleteTarget(null); }}
        onOk={() => void handleDelete()}
        okType="danger"
        okText={t('browser.mapping.delete')}
        cancelText={t('common.cancel')}
        confirmLoading={deleting}
        closeOnEsc={!deleting}
        maskClosable={!deleting}
      >
        {deleteTarget && t('browser.mapping.deleteDescription', { extension: deleteTarget.fileExt })}
      </CompactModal>
      </Wrapper>
    </>
  );

  return embedded ? content : <OpaquePageContainer>{content}</OpaquePageContainer>;
};

export default BrowserFileMappingsPage;
