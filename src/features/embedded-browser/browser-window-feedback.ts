import { createContext, useContext } from 'react';
import { Toast } from '@douyinfe/semi-ui';

type MessageType = 'info' | 'success' | 'warning' | 'error';
type WindowToast = Record<MessageType, (message: string) => void>;

export interface BrowserWindowFeedback {
  toast: WindowToast;
  writeText: (text: string) => Promise<void>;
}

export const defaultBrowserFeedback: BrowserWindowFeedback = {
  get toast() { return Toast; },
  writeText: text => navigator.clipboard.writeText(text),
};
export const BrowserFeedbackContext = createContext(defaultBrowserFeedback);

export function useBrowserWindowFeedback() {
  return useContext(BrowserFeedbackContext);
}
