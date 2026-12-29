import { useNavigate, useParams } from 'react-router-dom';
import styled from 'styled-components';
import OpaquePageContainer from '@/components/OpaquePageContainer';
import OutlineIcon from '@/components/ui/outline-icon';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { RecycleBinPage } from '@/features/system-workspace/views/recycle-bin';
import { useI18n } from '@/shared/i18n/react';

const Page = styled(OpaquePageContainer)`
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  padding-top: 36px;
  -webkit-app-region: drag;

  > * { -webkit-app-region: no-drag; }

  nav {
    display: flex;
    align-items: center;
    padding-inline: 10px;
    font-size: 13px;
    > button { margin-inline-end: auto; }
  }
`;

export default function RecycleBin() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();

  return (
    <Page>
      <RecycleBinPage libraryId={Number(id)} renderToolbar={controls => (
        <nav>
          <ThemeButton $variant="quiet" onClick={() => navigate(-1)}>
            <OutlineIcon name="back" variant="rounded" inheritColor />
            {t('trash.back')}
          </ThemeButton>
          {controls}
        </nav>
      )} />
    </Page>
  );
}
