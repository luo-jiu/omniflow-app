import { useLayoutEffect, useMemo, useRef, type ReactElement, type ReactNode } from 'react';
import { Toast } from '@douyinfe/semi-ui';
import { BrowserFeedbackContext, type BrowserWindowFeedback } from '../browser-window-feedback';

type MessageType = keyof BrowserWindowFeedback['toast'];

export function BrowserWindowFeedbackProvider({ target, children }: { target: Window; children: ReactNode }) {
  const [api, holder] = Toast.useToast() as [Record<MessageType, (options: { content: string }) => string>, ReactElement];
  const apiRef = useRef(api);
  useLayoutEffect(() => { apiRef.current = api; }, [api]);

  const feedback = useMemo<BrowserWindowFeedback>(() => {
    const notify = (type: MessageType) => (message: string) => {
      if (!target.closed) apiRef.current[type]({ content: message });
    };
    return {
      toast: { info: notify('info'), success: notify('success'), warning: notify('warning'), error: notify('error') },
      writeText: text => target.navigator.clipboard.writeText(text),
    };
  }, [target]);

  return <BrowserFeedbackContext.Provider value={feedback}>
    {children}
    <div className="semi-toast-wrapper" role="status"><div className="semi-toast-innerWrapper">{holder}</div></div>
  </BrowserFeedbackContext.Provider>;
}
