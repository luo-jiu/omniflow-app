import type { ButtonHTMLAttributes } from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import OutlineIcon from '@/components/ui/outline-icon';
import { I18nProvider } from '@/shared/i18n/react';
import FfmpegStatus from './FfmpegStatus';

vi.mock('@douyinfe/semi-ui', () => ({
  Button: ({ children, onClick, disabled }: ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button disabled={disabled} onClick={onClick}>{children}</button>
  ),
}));

afterEach(() => vi.unstubAllGlobals());

it('checks without installing, then reflects installation or recovery from failure', async () => {
  const missing = { executable: null, ffprobe: null, installer: 'homebrew', installing: false };
  const ready = { ...missing, executable: { version: '7.1', path: '/example/bin/ffmpeg' }, ffprobe: { version: '7.1', path: '/example/bin/ffprobe' } };
  const installFfmpeg = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(ready);
  const openFfmpegDownloadPage = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('window', { electronAPI: { getFfmpegStatus: async () => missing, installFfmpeg, openFfmpegDownloadPage } });
  const onAvailabilityChange = vi.fn();
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<I18nProvider locale="en-US"><FfmpegStatus onAvailabilityChange={onAvailabilityChange} /></I18nProvider>);
  });
  const findButton = (name: string) => renderer.root.findAllByType('button').find(button =>
    button.findAll(node => node.children.includes(name)).length || button.children.includes(name));
  expect(onAvailabilityChange).toHaveBeenLastCalledWith(false);
  expect(renderer.root.findByProps({ role: 'status' }).findByType(OutlineIcon).props.name).toBe('circle-x');
  expect(installFfmpeg).not.toHaveBeenCalled();
  await act(async () => findButton('Install with Homebrew')!.props.onClick());
  expect(renderer.root.findByProps({ role: 'alert' })).toBeTruthy();
  await act(async () => findButton('Open FFmpeg downloads')!.props.onClick());
  expect(openFfmpegDownloadPage).toHaveBeenCalledTimes(1);
  await act(async () => findButton('Install with Homebrew')!.props.onClick());
  expect(onAvailabilityChange).toHaveBeenLastCalledWith(true);
  expect(renderer.root.findByProps({ role: 'status' }).findByType(OutlineIcon).props.name).toBe('check');
  expect(renderer.root.findByProps({ role: 'status' }).props.title).toContain('/example/bin/ffprobe');
  expect(findButton('Install with Homebrew')).toBeUndefined();
  act(() => renderer.unmount());
});

it('shows a pending indicator until the check returns and reports a failed check separately from missing FFmpeg', async () => {
  let rejectCheck!: (reason: Error) => void;
  const checking = new Promise<never>((_, reject) => { rejectCheck = reject; });
  vi.stubGlobal('window', { electronAPI: { getFfmpegStatus: () => checking } });
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<I18nProvider locale="en-US"><FfmpegStatus /></I18nProvider>);
  });
  try {
    const statusIcon = () => renderer.root.findByProps({ role: 'status' }).findByType(OutlineIcon).props.name;
    expect(statusIcon()).toBe('loading');
    await act(async () => rejectCheck(new Error('unavailable')));
    expect(statusIcon()).toBe('alert');
    expect(renderer.root.findByProps({ role: 'alert' }).children).toContain('Could not check for FFmpeg. Try again in the desktop app.');
  } finally {
    act(() => renderer.unmount());
  }
});
