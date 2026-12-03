const ENABLE_RUNTIME_LOGS =
  process.env.NODE_ENV === 'test' ||
  Boolean(process.env.VITE_DEV_SERVER_URL || process.env.ELECTRON_RENDERER_URL) ||
  process.env.OMNIFLOW_ENABLE_RUNTIME_LOGS === 'true';

type RuntimeLogLevel = 'debug' | 'info' | 'log' | 'warn' | 'error';

// Electron emits this Node warning before did-fail-load, even when loadURL's
// rejected promise is handled. Keep both Node's default and trace output URL-free.
export function redactNavigationWarning(warning: Error) {
  if (warning.name !== 'electron' || !warning.message.startsWith('Failed to load URL: ')) return;
  const code = warning.message.match(/ with error: (ERR_[A-Z0-9_]+)$/)?.[1] ?? 'ERR_FAILED';
  warning.message = `Navigation failed (${code})`;
  warning.stack = `${warning.name}: ${warning.message}`;
}

const print = (level: RuntimeLogLevel, ...args: unknown[]) => {
  if (!ENABLE_RUNTIME_LOGS) return;
  console[level](...args);
};

export const runtimeLogger = {
  debug: (...args: unknown[]) => print('debug', ...args),
  info: (...args: unknown[]) => print('info', ...args),
  log: (...args: unknown[]) => print('log', ...args),
  warn: (...args: unknown[]) => print('warn', ...args),
  error: (...args: unknown[]) => print('error', ...args),
};
