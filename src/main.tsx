import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import 'normalize.css'

import '@douyinfe/semi-ui/dist/css/semi.min.css';
import '@/assets/css/index.less' // 重置 css
import {HashRouter} from "react-router-dom";
import { installDesktopPlatformDomState } from '@/platform';
import { installAppInputModalityTracking } from '@/components/ui/input-modality';
import { CompactSelectPopupStyle } from '@/components/ui/compact-select';

import { mediaRegistry } from '@/contexts/media-registry.singleton';
import { connectSystemMediaSessions } from '@/contexts/system-media-session';
import { connectBrowserMedia } from '@/features/embedded-browser/services/browser-media-registry';

const disconnectMediaSessions = connectSystemMediaSessions(mediaRegistry, window);
import.meta.hot?.dispose(disconnectMediaSessions);
const disconnectBrowserMedia = connectBrowserMedia(mediaRegistry, window.electronBrowserMedia);
import.meta.hot?.dispose(disconnectBrowserMedia);

const disposePlatformDomState = installDesktopPlatformDomState();
import.meta.hot?.dispose(disposePlatformDomState);
installAppInputModalityTracking();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
      <HashRouter>
        <CompactSelectPopupStyle />
        <App />
      </HashRouter>
  </React.StrictMode>,
)
