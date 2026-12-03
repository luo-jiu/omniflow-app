import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import { I18nProvider } from '@/shared/i18n/react';
import type {
  EmbeddedBrowserCapturedResource, EmbeddedBrowserResourceCaptureSnapshot, EmbeddedBrowserResourceStateChange,
} from '../types';
import EmbeddedBrowserResourcePanel from './EmbeddedBrowserResourcePanel';

vi.mock('@douyinfe/semi-ui', () => ({ Popover: 'div', Toast: {} }));

const tabId = 'fixture-tab';
let view: TestRenderer.ReactTestRenderer;

function resource(file: string, kind: EmbeddedBrowserCapturedResource['kind'] = 'media'): EmbeddedBrowserCapturedResource {
  return { id: file, tabId, capturedAt: 1, kind, source: 'network', ext: file.split('.').pop(), url: `https://fixture.test/${file}` };
}

async function mount(resources: EmbeddedBrowserCapturedResource[], captureMode: EmbeddedBrowserResourceCaptureSnapshot['captureMode']) {
  const setCaptureFeature = vi.fn();
  let revision = 1;
  let notify: (change: EmbeddedBrowserResourceStateChange) => void;
  vi.stubGlobal('window', {
    localStorage: { getItem: () => null, setItem: vi.fn() },
    addEventListener: vi.fn(), removeEventListener: vi.fn(), setInterval: vi.fn(), clearInterval: vi.fn(),
    electronEmbeddedBrowser: {
      listCapturedResources: async () => ({ status: 'active', tabId, revision, incarnation: 1, captureMode, resources }),
      onResourceStateChange: (listener: typeof notify) => { notify = listener; return () => {}; },
      listEnabledExternalTools: async () => [],
      getCatchToolkitState: async () => null,
      setCaptureFeature,
    },
  });
  await act(async () => {
    view = TestRenderer.create(<I18nProvider locale="en-US"><EmbeddedBrowserResourcePanel activeTabId={tabId} /></I18nProvider>);
  });
  return {
    setCaptureFeature,
    receive(row: EmbeddedBrowserCapturedResource) {
      act(() => notify({ type: 'upsert', tabId, revision: ++revision, incarnation: 1, resources: [row] }));
    },
  };
}

function button(label: string) {
  return view.root.find(node => node.type === 'button' && (node.props['aria-label'] === label || node.children.includes(label)));
}

afterEach(() => {
  act(() => view?.unmount());
  vi.unstubAllGlobals();
});

it.each([true, false])('keeps list state and opens an existing buffer session without restarting it (recording=%s)', async recording => {
  const tracks: EmbeddedBrowserCapturedResource[] = recording ? [] : [
    { ...resource('buffer.mp4'), source: 'probe', resourceType: 'mse-stream', contentLength: 64 },
  ];
  const { setCaptureFeature } = await mount([resource('clip.mp4'), resource('poster.jpg', 'image'), ...tracks], recording ? 'network+buffered' : 'network');
  act(() => button('Filters and actions').props.onClick());
  const filter = () => view.root.findByProps({ className: 'resource-panel-filter-input' });
  const select = () => view.root.findByProps({ 'aria-label': 'Select clip.mp4' });
  const details = () => view.root.findByProps({ className: 'resource-card-details' });
  act(() => filter().props.onChange({ target: { value: 'clip' } }));
  act(() => select().props.onChange());
  act(() => details().props.onToggle({ currentTarget: { open: true } }));
  for (let visit = 0; visit < 2; visit++) {
    act(() => button(recording ? 'Buffer capture on' : 'Capture buffer').props.onClick());
    expect(button(recording ? 'Stop buffer capture' : 'Resume buffer capture')).toBeDefined();
    act(() => button('Back to resources').props.onClick());
    expect(button('Stop capture')).toBeDefined();
    expect(filter().props.value).toBe('clip');
    expect(view.root.findAllByProps({ 'aria-label': 'Select poster.jpg' })).toHaveLength(0);
    expect(select().props.checked).toBe(true);
    expect(details().props.open).toBe(true);
  }
  expect(setCaptureFeature).not.toHaveBeenCalled();
});

it('collapses existing segments when a playlist arrives, then respects a manual expansion as more results arrive', async () => {
  const { receive } = await mount([resource('first.ts')], 'network');
  const expanded = () => button('Media segments').props['aria-expanded'];
  expect(expanded()).toBe(true);
  receive(resource('master.m3u8', 'manifest'));
  expect(expanded()).toBe(false);
  expect(view.root.findAllByProps({ 'aria-label': 'Select first.ts' })).toHaveLength(0);
  act(() => button('Media segments').props.onClick());
  receive(resource('second.ts'));
  receive(resource('alternate.m3u8', 'manifest'));
  expect(expanded()).toBe(true);
  expect(view.root.findByProps({ 'aria-label': 'Select second.ts' })).toBeDefined();
});
