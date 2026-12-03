import { expect, it } from 'vitest';
import { redactNavigationWarning } from './runtimeLogger';

it('keeps the Chromium error while removing the failed navigation URL from Node warning output', () => {
  const message = 'Failed to load URL: https://fixture.test/?code=private with error: ERR_CERT_AUTHORITY_INVALID';
  const warning = new Error(message);
  warning.name = 'electron';
  // Node or another listener may already have formatted the full stack.
  expect(warning.stack).toContain('private');
  redactNavigationWarning(warning);
  expect(warning.message).toBe('Navigation failed (ERR_CERT_AUTHORITY_INVALID)');
  expect(warning.stack).not.toContain('fixture.test');
  const ordinary = new Error(message);
  redactNavigationWarning(ordinary);
  expect(ordinary.message).toBe(message);
});
