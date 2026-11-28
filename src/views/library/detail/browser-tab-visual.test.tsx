import TestRenderer, { act } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import type { BrowserTab } from './workspace-state';
import { BrowserTabVisual } from './bookmark-visuals';

vi.mock('@/features/embedded-browser/services/favicon-cache', () => ({
  getCachedFaviconDataUrl: () => undefined,
}));
vi.mock('@douyinfe/semi-icons', () => ({ IconGlobeStroke: () => null }));

it('replaces the site icon with the spinner and restores the site icon once loading ends', () => {
  const iconUrl = 'data:image/png;base64,AA==';
  const tab: BrowserTab = { id: 'page', title: 'Example', url: 'https://example.test/', iconUrl };
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<BrowserTabVisual tab={{ ...tab, isLoading: true }} />); });
  expect(renderer.root.findAllByType('img')).toHaveLength(0);
  expect(renderer.root.findByType('svg').props.className).toContain('lucide-loader-circle');

  act(() => renderer.update(<BrowserTabVisual tab={{ ...tab, isLoading: false }} />));
  expect(renderer.root.findByType('svg').props.className).toMatch(/lucide-globe/);
  act(() => renderer.root.findByType('img').props.onLoad());
  expect(renderer.root.findAllByType('svg')).toHaveLength(0);
  expect(renderer.root.findByType('img').props.src).toBe(iconUrl);

  act(() => renderer.root.findByType('img').props.onError());
  expect(renderer.root.findByType('svg').props.className).toMatch(/lucide-globe/);
  act(() => renderer.unmount());
});
