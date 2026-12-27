import { useNavigate, useParams } from 'react-router-dom';
import styled from 'styled-components';
import OpaquePageContainer from '@/components/OpaquePageContainer';
import OutlineIcon from '@/components/ui/outline-icon';
import { ThemeButton } from '@/components/ui/theme-foundation';
import { RecycleBinPage } from '@/features/system-workspace/views/recycle-bin';
import { useI18n } from '@/shared/i18n/react';

const Page = styled(OpaquePageContainer)`
  box-sizing: border-box;
  padding: 36px 12px 0;
  -webkit-app-region: drag;

  > * { -webkit-app-region: no-drag; }

  nav {
    width: 100%;
    max-width: 920px;
    margin: 0 auto;
    font-size: 13px;
  }
`;

export default function RecycleBin() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { id } = useParams<{ id: string }>();

  return (
    <Page>
      <nav>
        <ThemeButton $variant="quiet" onClick={() => navigate(-1)}>
          <OutlineIcon name="back" variant="rounded" inheritColor />
          {t('trash.back')}
        </ThemeButton>
      </nav>
      <RecycleBinPage libraryId={Number(id)} />
    </Page>
  );
}
