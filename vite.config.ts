import { defineConfig, loadEnv } from 'vite'
import os from 'node:os'
import { rmSync } from 'node:fs'
import path from 'node:path'
import electron from 'vite-plugin-electron/simple'
import type { ElectronOptions } from 'vite-plugin-electron'
import react from '@vitejs/plugin-react'
import { directoryMenuBitmaps } from './tools/directory-menu-bitmaps'

function normalizeBaseUrl(url: string): string {
  return String(url || '').replace(/\/+$/, '');
}

function resolveViteCacheDir(): string {
  const configured = process.env.OMNIFLOW_VITE_CACHE_DIR?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  // Each dev server gets an isolated optimized-deps directory. Sharing
  // node_modules/.vite lets parallel agents delete one another's chunks.
  return path.join(os.tmpdir(), 'omniflow-vite', String(process.pid));
}

function parseHttpOrigins(value: string, variableName: string): string[] {
  return value
    .split(/[\s,]+/)
    .map(item => item.trim())
    .filter(Boolean)
    .map(item => {
      const parsed = new URL(item);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error(`${variableName} only accepts http(s) origins: ${item}`);
      }
      return parsed.origin;
    });
}

function resolveNetworkOrigins(mode: string): {
  apiOrigin: string;
  apiWsOrigin: string;
  connectSources: string;
} {
  const env = loadEnv(mode, process.cwd(), '');
  const fallbackBaseUrl = 'http://127.0.0.1:8850/api';
  const baseUrl = normalizeBaseUrl(env.VITE_API_BASE_URL || fallbackBaseUrl);
  const storageOrigins = parseHttpOrigins(
    env.VITE_STORAGE_ORIGINS || 'http://localhost:9000 http://127.0.0.1:9000',
    'VITE_STORAGE_ORIGINS',
  );
  try {
    const parsed = new URL(baseUrl);
    const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
    const apiOrigin = parsed.origin;
    const apiWsOrigin = `${wsProtocol}//${parsed.host}`;
    return {
      apiOrigin,
      apiWsOrigin,
      connectSources: Array.from(new Set([
        apiOrigin,
        apiWsOrigin,
        'http://localhost:9000',
        'http://127.0.0.1:9000',
        ...storageOrigins,
      ])).join(' '),
    };
  } catch {
    return {
      apiOrigin: 'http://127.0.0.1:8850',
      apiWsOrigin: 'ws://127.0.0.1:8850',
      connectSources: Array.from(new Set([
        'http://127.0.0.1:8850',
        'ws://127.0.0.1:8850',
        'http://localhost:9000',
        'http://127.0.0.1:9000',
        ...storageOrigins,
      ])).join(' '),
    };
  }
}

const startDevDesktop: NonNullable<ElectronOptions['onstart']> = ({ startup }) =>
  startup(['.'], { env: { ...process.env, OMNIFLOW_DEV_BUILD_PID: String(process.pid) } })

const rendererPages = { main: 'index.html', overlay: 'overlay.html' }

// https://vitejs.dev/config/
export default defineConfig(({ mode, command }) => {
  const devOutput = command === 'serve' && !process.env.VITEST ? `.cache/electron-dev/${process.pid}` : undefined
  if (devOutput) process.once('exit', () => {
    try { rmSync(path.resolve(__dirname, devOutput), { recursive: true, force: true }) } catch { /* may still be in use on Windows */ }
  })
  const desktopOutput = devOutput ?? 'dist-electron'
  const { connectSources } = resolveNetworkOrigins(mode);
  const env = loadEnv(mode, process.cwd(), '');
  const apiBaseUrl = normalizeBaseUrl(
    process.env.VITE_API_BASE_URL
      || env.VITE_API_BASE_URL
      || 'http://127.0.0.1:8850/api',
  );
  const updateBaseUrl = normalizeBaseUrl(
    process.env.VITE_UPDATE_BASE_URL || env.VITE_UPDATE_BASE_URL || '',
  );
  return {
  cacheDir: resolveViteCacheDir(),
  // Workers referenced by new URL are outside the HTML scan. Discover their
  // dependencies before the first spreadsheet thumbnail can trigger a full reload.
  optimizeDeps: { entries: [...Object.values(rendererPages), 'src/**/*.worker.ts'] },
  plugins: [
    directoryMenuBitmaps(),
    {
      name: 'omniflow-csp-network-origins',
      transformIndexHtml(html) {
        return html.replaceAll('__OMNIFLOW_CSP_CONNECT_SOURCES__', connectSources);
      },
    },
    react(),
    electron({
      main: {
        onstart: startDevDesktop,
        // Shortcut of `build.lib.entry`.
        entry: { main: 'electron/main.ts', 'agent-document-worker': 'electron/service/agent/documents/document-worker.ts',
          'agent-file-diff-worker': 'electron/service/agent/agent-file-diff-worker.ts' },
        vite: {
          plugins: [directoryMenuBitmaps()],
          define: {
            __OMNIFLOW_API_BASE_URL__: JSON.stringify(apiBaseUrl),
            __OMNIFLOW_STORAGE_ORIGINS__: JSON.stringify(parseHttpOrigins(env.VITE_STORAGE_ORIGINS || 'http://localhost:9000 http://127.0.0.1:9000', 'VITE_STORAGE_ORIGINS')),
            __OMNIFLOW_UPDATE_BASE_URL__: JSON.stringify(updateBaseUrl),
          },
          build: {
            outDir: desktopOutput,
            minify: false,
            rollupOptions: {
              // The Tree-sitter CommonJS runtime derives its own URL from __filename
              // during module evaluation, so it must remain a real Node dependency.
              external: ['sqlite3', '@vscode/tree-sitter-wasm', 'pdfjs-dist/legacy/build/pdf.mjs', '@napi-rs/canvas'],
            },
          },
        },
      },
      preload: {
        onstart(args) {
          if ('electronApp' in process && process.electronApp) args.reload()
          else return startDevDesktop(args)
        },
        // Shortcut of `build.rollupOptions.input`.
        // Preload scripts may contain Web assets, so use the `build.rollupOptions.input` instead `build.lib.entry`.
        input: { preload: path.join(__dirname, 'electron/preload.ts'), 'browser-credential-preload': path.join(__dirname, 'electron/browser-credential-preload.ts') },
        vite: { build: { outDir: desktopOutput, rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs', inlineDynamicImports: false } } } },
      },
      // Ployfill the Electron and Node.js API for Renderer process.
      // If you want use Node.js in Renderer process, the `nodeIntegration` needs to be enabled in the Main process.
      // See 👉 https://github.com/electron-vite/vite-plugin-electron-renderer
      renderer: process.env.NODE_ENV === 'test'
        // https://github.com/electron-vite/vite-plugin-electron-renderer/issues/78#issuecomment-2053600808
        ? undefined
        : {},
    }),
  ],
  resolve: {
    alias: [
      {
        find: /^react-dom$/,
        replacement: path.resolve(__dirname, 'src/utils/react-dom-compat.ts'),
      },
      {
        find: /^react-dom-actual$/,
        replacement: path.resolve(__dirname, 'node_modules/react-dom/index.js'),
      },
      {
        find: '@',
        replacement: path.resolve(__dirname, 'src'),
      },
    ],
  },
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, rendererPages.main),
        overlay: path.resolve(__dirname, rendererPages.overlay),
      },
    },
  },
  test: {
    // This file is a Node `node:test` suite and is run by cat-catch:test-sync.
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/cypress/**',
      '**/.{idea,git,cache,output,temp}/**',
      'tools/cat-catch-sync/validate.test.mjs',
    ],
  },
  server: {
    watch: { ignored: ['**/.cache/electron-dev/**'] },
    port: 8849,
    host: '127.0.0.1',
    strictPort: true,
    headers: {
      'Content-Security-Policy':
        `default-src 'self'; connect-src 'self' omniflow-local-file: ${connectSources}; img-src 'self' data: blob: omniflow-preview: omniflow-local-file: http: https:; media-src 'self' data: blob: omniflow-local-file: http: https:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline';`
    }
  },
}
})
