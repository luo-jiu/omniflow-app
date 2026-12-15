import ReactDOM from 'react-dom/client';
import 'normalize.css';
import '@douyinfe/semi-ui/dist/css/semi.min.css';
import '@/assets/css/index.less';

import { installAppInputModalityTracking } from '@/components/ui/input-modality';
import { CompactSelectPopupStyle } from '@/components/ui/compact-select';
import { SemiI18nProvider } from '@/shared/i18n/SemiI18nProvider';
import { OverlayThemeBridge } from './OverlayThemeBridge';
import { OverlayLanguageBridge } from './OverlayLanguageBridge';
import { OverlayHost } from './OverlayHost';

installAppInputModalityTracking();

// NOTE: Intentionally NOT wrapped in React.StrictMode.
// Semi UI's Modal uses an internal portal that gets torn down on the
// StrictMode dev-mode cleanup and does not always re-attach on remount,
// causing the modal to silently fail to render.
ReactDOM.createRoot(document.getElementById('root')!).render(
  <OverlayLanguageBridge>
    <SemiI18nProvider>
      <OverlayThemeBridge>
        <CompactSelectPopupStyle />
        <OverlayHost />
      </OverlayThemeBridge>
    </SemiI18nProvider>
  </OverlayLanguageBridge>,
);
