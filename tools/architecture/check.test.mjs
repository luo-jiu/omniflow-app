import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';
import { checkArchitecture } from './check.mjs';

const violations = files => checkArchitecture(new Map(Object.entries(files))).errors;

describe('runtime dependencies', () => {
  it.each([
    ['src/views/index.tsx', 'import { ipcRenderer } from "electron"', 'Electron or Node'],
    ['src/service/x.ts', 'export * from "fs/promises"', 'Electron or Node'],
    ['src/hooks/x.ts', 'const load = () => import("electron/renderer")', 'Electron or Node'],
    ['src/features/x.ts', 'const a = require("node:fs")', 'Electron or Node'],
    ['src/features/x.ts', 'import path = require("path")', 'Electron or Node'],
    ['src/service/x.ts', 'import { useState } from "react"', 'component or hook'],
    ['electron/main.ts', 'import { createRoot } from "react-dom/client"', 'React or the renderer'],
  ])('rejects %s loading %s', (file, source, message) => {
    expect(violations({ [file]: source })).toEqual([expect.stringContaining(message)]);
  });

  it.each([
    ['src/components/ui/button.tsx', 'export * from "@/features/missing/../files"', 'src/features/files/index.ts', 'shared UI'],
    ['src/service/session.ts', 'import "../components/ui/alert.js"', 'src/components/ui/alert.tsx', 'renderer UI'],
    ['src/service/session.ts', 'import "/src/features/files/hooks/useFiles"', 'src/features/files/hooks/useFiles.ts', 'renderer UI'],
    ['src/views/page.tsx', 'import "@/service/request/ipcRequest"', 'src/service/request/ipcRequest.ts', 'domain service'],
    ['src/features/files/a.ts', 'import("../../views/page")', 'src/views/page.tsx', 'import pages'],
    ['src/shared/session.ts', 'import { type T, value } from "@/features/x"', 'src/features/x.ts', 'business implementations'],
    ['src/service/x.ts', 'import "../../electron/service/host"', 'electron/service/host.ts', 'named preload'],
    ['electron/main.ts', 'export * from "../src/views"', 'src/views/index.tsx', 'React or the renderer'],
    ['electron/main.ts', 'import "@/features/profile/ProfilePage"', 'src/features/profile/ProfilePage.tsx', 'React or the renderer'],
  ])('resolves %s loading %s', (file, source, target, message) => {
    const errors = violations({ [file]: '\n' + source, [target]: 'export const value = 1' });
    expect(errors).toEqual([expect.stringContaining(message)]);
    expect(errors[0]).toContain(`${file}:2`);
  });

  it('follows shared modules and re-exports across processes without looping on cycles', () => {
    const files = {
      'src/features/browser.ts': 'export * from "../../electron/service/embedded-browser/contracts/media"',
      'electron/service/embedded-browser/contracts/media.ts': 'export * from "./model"',
      'electron/service/embedded-browser/contracts/model.ts': 'import "./media"',
      'electron/preload.ts': 'import "../src/shared/types"',
      'src/shared/types.ts': 'export type { Page } from "@/views/page"',
      'src/views/page.tsx': 'import "react"',
    };
    expect(violations(files)).toEqual([]);
    files['electron/service/embedded-browser/contracts/model.ts'] += '; import "node:path"';
    files['src/shared/types.ts'] += '; import "react"';
    expect(violations(files)).toEqual([
      expect.stringContaining('model.ts:1 (node:path)'),
      expect.stringContaining('types.ts:1 (react)'),
    ]);
  });

  it.each([
    ['embedded-browser', 'embeddedBrowserMainController'],
    ['agent', 'agent/agent-orchestrator'],
  ])('keeps %s orchestration independent of its entry point at runtime', (domain, entry) => {
    const part = `electron/service/${domain}/orchestration/part.ts`;
    const bridge = `electron/service/${domain}/bridge.ts`;
    const files = {
      [`electron/service/${entry}.ts`]: `import "/${part}"`,
      'electron/main.ts': `import "./service/${entry}"`,
      [part]: `import type { T } from "/electron/service/${entry}"; import "../bridge"`,
      [bridge]: `export type { T } from "/electron/service/${entry}"`,
    };
    expect(violations(files)).toEqual([]);
    const reExport = `export * from "/electron/service/${entry}"`;
    expect(violations({ ...files, [bridge]: reExport })).toEqual([expect.stringContaining(bridge)]);
    expect(violations({ ...files, [part]: `import("/electron/service/${entry}")` }))
      .toEqual([expect.stringContaining(part)]);
  });

  it.each([
    ['src/features/file-explorer/components/directory-tree', 'hooks/useSelection.ts'],
    ['src/views/library/detail', 'workspace/browser.ts'],
  ])('prevents runtime imports back into %s from its own orchestration', (directory, child) => {
    const entry = directory + '/index.tsx';
    const part = directory + '/' + child;
    const files = {
      'src/router/index.tsx': `import "/${directory}"`,
      [entry]: `import "./${child}"`,
      [part]: 'import type { Props } from ".."; import "@/bridge"',
      'src/bridge.ts': `export type { Props } from "/${directory}"`,
    };
    expect(violations(files)).toEqual([]);
    expect(violations({ ...files, [part]: 'import("..")' })).toEqual([expect.stringContaining(part)]);
    expect(violations({ ...files, 'src/bridge.ts': `export * from "/${directory}"` }))
      .toEqual([expect.stringContaining('src/bridge.ts')]);
  });

  it('follows a library feature through a bridge back to the detail page', () => {
    expect(violations({
      'src/features/library-workspace/panels.ts': 'import "@/bridge"',
      'src/bridge.ts': 'export * from "@/views/library/detail"',
      'src/views/library/detail/index.tsx': 'export const view = 1',
    })).toEqual([expect.stringContaining('src/bridge.ts')]);
  });

  it('keeps type-only contracts, service wrappers and page composition legal', () => {
    expect(violations({
      'src/features/system-workspace/views/profile/index.tsx': 'import "@/views/profile"',
      'src/views/profile/index.tsx': 'import "@/components/ui/toolbar"',
      'src/components/ui/toolbar.tsx': 'import "@/service/menu"; import type { T } from "@/features/files"',
      'src/service/menu.ts': 'import { type T } from "electron"; type P = import("node:path").PlatformPath',
      'src/features/files.ts': 'export { type Profile } from "@/views/profile"',
      'src/shared/i18n/react.ts': 'export * from "./I18nProvider"',
      'src/shared/i18n/I18nProvider.tsx': 'import "react"',
    })).toEqual([]);
  });
});

describe('renderer ESLint configuration', () => {
  const lint = new ESLint({ cwd: fileURLToPath(new URL('../../', import.meta.url)) });
  const rules = async (filePath, text) => {
    const [result] = await lint.lintText(text, { filePath });
    return result.messages.map(item => item.ruleId);
  };

  it.each([
    ['src/service/x.ts', 'window.ipcRenderer.invoke("raw")', 'no-restricted-properties'],
    ['src/features/x.ts', 'globalThis["ipcRenderer"].send("raw")', 'no-restricted-properties'],
    ['src/hooks/x.ts', 'const { ipcRenderer: ipc } = window; ipc.on("raw", cb)', 'no-restricted-properties'],
    ['src/views/page.tsx', 'ipcRenderer.send("raw")', 'no-restricted-globals'],
    ['src/views/page.tsx', 'window.electronAPI.fetch("/v1")', 'no-restricted-properties'],
    ['src/views/page.tsx', 'fetch("/v1")', 'no-restricted-globals'],
    ['src/components/ui/row.tsx', 'window["electronAgent"].run()', 'no-restricted-properties'],
    ['src/components/ui/row.tsx', 'window.electronEmbeddedBrowser?.closeTab(id)', 'no-restricted-properties'],
    ['src/views/library/detail/index.tsx', 'const {electronAgent} = window; electronAgent.run()', 'no-restricted-properties'],
    ['src/views/page.tsx', 'window.electronEmbeddedBrowser.closeTab(id)', 'no-restricted-properties'],
    ['src/layouts/page.tsx', 'navigator.userAgent.includes("Mac")', 'no-restricted-properties'],
    ['src/features/system-workspace/views/a.tsx', 'void window.electronWindow.platform', 'no-restricted-properties'],
    ['src/main.tsx', 'import { render as mount } from "react-dom"; mount(el, root)', 'no-restricted-imports'],
    ['src/main.tsx', 'ReactDOM.render(el, root)', 'no-restricted-properties'],
    ['src/features/rename.ts', 'Modal.confirm(options)', 'no-restricted-syntax'],
    ['src/views/album.tsx', 'Modal["confirm"](options)', 'no-restricted-syntax'],
  ])('flags %s using %s', async (file, text, rule) => {
    expect(await rules(file, text)).toContain(rule);
  });

  it('keeps platform detection, typed bridge services, test doubles and host IPC legal', async () => {
    expect(await rules('src/components/ui/compact-confirm.ts', 'Modal.confirm(options)')).toEqual([]);
    expect(await rules('src/features/x.ts', 'appearance.confirm(token)')).toEqual([]);
    expect(await rules('src/platform/runtime.ts', 'void navigator.userAgent')).toEqual([]);
    expect(await rules('src/service/request/ipcRequest.ts', 'window.electronAPI.fetch(url)')).toEqual([]);
    expect(await rules('src/views/library/detail/index.tsx', 'window.electronEmbeddedBrowser.closeTab(id)')).toEqual([]);
    expect(await rules('src/components/ui/row.test.tsx', 'window.electronAgent.run()')).toEqual([]);
    expect(await rules('electron/preload.ts', 'ipcRenderer.invoke("channel")')).toEqual([]);
  });
});
