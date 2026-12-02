import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { useBrowserWindowFeedback } from './browser-window-feedback';
import { BrowserWindowFeedbackProvider } from './components/BrowserWindowFeedbackProvider';
import { copyResourceUrl } from './resources/services/embedded-browser-resource-download-actions';

const mainSuccess = vi.hoisted(() => vi.fn());
vi.mock('@douyinfe/semi-ui', () => ({
  Toast: {
    success: mainSuccess,
    useToast() {
      const [message, setMessage] = React.useState('');
      return [{ success: ({ content }: { content: string }) => setMessage(content) }, <output>{message}</output>];
    },
  },
}));

function Copy({ url }: { url: string }) {
  const feedback = useBrowserWindowFeedback();
  return <button onClick={() => copyResourceUrl(url, feedback)}>复制链接</button>;
}

it('keeps an async resource copy and its feedback in the physical window that started it', async () => {
  let finish!: () => void;
  const copyFirst = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  const copyOther = vi.fn(() => Promise.resolve());
  const makeTarget = (writeText: (text: string) => Promise<void>) =>
    ({ navigator: { clipboard: { writeText } }, closed: false }) as unknown as Window;
  const first = makeTarget(copyFirst);
  const other = makeTarget(copyOther);
  const tree = TestRenderer.create(<>
    <BrowserWindowFeedbackProvider target={first}><Copy url="one" /></BrowserWindowFeedbackProvider>
    <BrowserWindowFeedbackProvider target={other}><Copy url="two" /></BrowserWindowFeedbackProvider>
  </>);
  try {
    const [firstButton, secondButton] = tree.root.findAllByType('button');
    const firstCopy = firstButton.props.onClick();
    await act(async () => secondButton.props.onClick());
    const messages = () => tree.root.findAllByType('output').map(out => out.children.join(''));
    expect(messages()).toEqual(['', '链接已复制']);
    await act(async () => { finish(); await firstCopy; });
    expect(messages()).toEqual(['链接已复制', '链接已复制']);
    expect(copyFirst.mock.calls).toEqual([['one']]);
    expect(copyOther.mock.calls).toEqual([['two']]);
    expect(mainSuccess).not.toHaveBeenCalled();
  } finally {
    tree.unmount();
  }
});

it('keeps the standard toast and clipboard in a complete window', async () => {
  const writeText = vi.fn();
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const tree = TestRenderer.create(<Copy url="main" />);
  try {
    await act(async () => tree.root.findByType('button').props.onClick());
    expect(writeText).toHaveBeenCalledWith('main');
    expect(mainSuccess).toHaveBeenCalledWith('链接已复制');
  } finally {
    tree.unmount();
    vi.unstubAllGlobals();
  }
});
