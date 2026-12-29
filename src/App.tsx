import {useEffect, useLayoutEffect} from 'react'
import MainLayout from "@/layouts/MainLayout";
import {useRoutes} from "react-router-dom";
import {lazy, Suspense, useSyncExternalStore} from "react";
import routes from "@/router";
import { AuthProvider } from "@/contexts/AuthContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import UserPreferencesBootstrap from '@/features/user/preferences/UserPreferencesBootstrap';
import SyncedUserPreferencesProvider from '@/features/user/preferences/SyncedUserPreferencesProvider';
import FloatingMiniVideoPlayer from '@/features/file-viewer/components/floating-mini-video-player';
import { getRetainedToolWorkspaces, subscribeToolWorkspaces } from '@/features/tool-workspace/retained-workspace-store';
import AgentLibraryRunLifecycle from '@/features/library-workspace/AgentLibraryRunLifecycle';
import ChromeCollector from '@/features/chrome-collector/ChromeCollector';
import { isRuntimeLogEnabled, runtimeLogger } from '@/utils/runtimeLogger';
import { I18nProvider } from '@/shared/i18n/react';
import { SemiI18nProvider } from '@/shared/i18n/SemiI18nProvider';
import { useAppLanguage } from '@/features/user/preferences/app-language';
import { publishDesktopLanguage } from '@/service/i18n/desktop-language.api';
import '@/features/resource-monitor/services/resource-monitor-runtime';
import './App.css'

const RetainedToolWorkspaces = lazy(() => import('@/features/tool-workspace/retained-workspaces')
  .then(module => ({ default: module.RetainedToolWorkspaces })));

function ToolWorkspacesHost() {
  const hasSessions = useSyncExternalStore(subscribeToolWorkspaces, () => getRetainedToolWorkspaces().length > 0);
  return hasSessions ? <Suspense fallback={null}><RetainedToolWorkspaces /></Suspense> : null;
}

function isBrowserHistoryMouseEvent(event: MouseEvent) {
  return event.button === 3 || event.button === 4
}

function App() {
  const locale = useAppLanguage();
  useLayoutEffect(() => {
    document.documentElement.lang = locale;
    publishDesktopLanguage(locale);
  }, [locale]);

  useEffect(() => {
    if (!isRuntimeLogEnabled()) return;
    const fetchData = async () => {
      try {
        const data = await window.electronAPI.getStaticData()
        runtimeLogger.debug('totalStorage:', data.totalStorage)
        runtimeLogger.debug('cpuModel:', data.cpuModel)
        runtimeLogger.debug('totalMemoryGB:', data.totalMemoryGB)
      } catch (error) {
        runtimeLogger.error('failed to get static data:', error)
      }
    }
    void fetchData()
  }, [])

  useEffect(() => {
    const preventBrowserHistoryMouseNavigation = (event: MouseEvent) => {
      if (!isBrowserHistoryMouseEvent(event)) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation()
    }

    const listenerOptions: AddEventListenerOptions = {
      capture: true,
      passive: false,
    }

    window.addEventListener('mousedown', preventBrowserHistoryMouseNavigation, listenerOptions)
    window.addEventListener('mouseup', preventBrowserHistoryMouseNavigation, listenerOptions)
    window.addEventListener('auxclick', preventBrowserHistoryMouseNavigation, listenerOptions)
    window.addEventListener('click', preventBrowserHistoryMouseNavigation, listenerOptions)

    return () => {
      window.removeEventListener('mousedown', preventBrowserHistoryMouseNavigation, listenerOptions)
      window.removeEventListener('mouseup', preventBrowserHistoryMouseNavigation, listenerOptions)
      window.removeEventListener('auxclick', preventBrowserHistoryMouseNavigation, listenerOptions)
      window.removeEventListener('click', preventBrowserHistoryMouseNavigation, listenerOptions)
    }
  }, [])

  return (
    <I18nProvider locale={locale}>
      <SemiI18nProvider>
        <ThemeProvider>
          <AuthProvider>
            <ChromeCollector />
            <AgentLibraryRunLifecycle />
            <SyncedUserPreferencesProvider>
              <UserPreferencesBootstrap />
              <MainLayout>
                <Suspense fallback={null}>
                  {useRoutes(routes)}
                </Suspense>
                <ToolWorkspacesHost />
                <FloatingMiniVideoPlayer />
              </MainLayout>
            </SyncedUserPreferencesProvider>
          </AuthProvider>
        </ThemeProvider>
      </SemiI18nProvider>
    </I18nProvider>
  )
}

export default App
