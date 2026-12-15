import { describe, expect, it } from 'vitest';
import {
  idleDelayMs, isKeptActiveHost, MAX_ACTIVE_SITES, parseBrowserMemorySaverSettings, resolveSiteHost,
} from './tab-memory-saver';

describe('tab memory policies', () => {
  it.each(['files', 'browser'] as const)('keeps the promised order of %s modes under either memory condition', scope => {
    for (const low of [false, true]) {
      const balanced = idleDelayMs(scope, 'balanced', low);
      expect(idleDelayMs(scope, 'moderate', low)).toBeGreaterThan(balanced);
      expect(idleDelayMs(scope, 'maximum', low)).toBeLessThan(balanced);
    }
  });

  it('separates the two idle schedules and shortens both under memory pressure', () => {
    for (const level of ['moderate', 'balanced', 'maximum'] as const) {
      const files = idleDelayMs('files', level, false);
      const web = idleDelayMs('browser', level, false);
      expect(files).toBeLessThan(web);
      expect(idleDelayMs('files', level, true)).toBeLessThan(files);
      expect(idleDelayMs('browser', level, true)).toBeLessThan(web);
    }
  });

  it('persists canonical hosts only, including IDNs, IPv6 and local servers', () => {
    expect(resolveSiteHost(' https://WS.Example.Com.:8443/path?key=one#two ')).toBe('ws.example.com');
    expect(resolveSiteHost('localhost:4300')).toBe('localhost');
    expect(resolveSiteHost('[::1]:9090')).toBe('[::1]');
    expect(resolveSiteHost('例子.测试')).toBe('xn--fsqu00a.xn--0zwm56d');
    for (const value of ['', 'file:///private', '/no-host', 'https:///missing', 'http:/bad', '*.test', 'bad website', 'https://me:password@example.com',
      'example..org', 'a\\b', 'javascript:alert(1)', 'bad-.test', 'ws://example.org']) expect(resolveSiteHost(value)).toBeNull();
    expect(isKeptActiveHost('static.example.org', ['example.org'])).toBe(true);
    expect(isKeptActiveHost('notexample.org', ['example.org'])).toBe(false);
    expect(isKeptActiveHost('example.org.other', ['example.org'])).toBe(false);
  });

  it('rejects untrusted, oversized or malformed preferences as a whole', () => {
    const parse = (mode: unknown, keepActiveSites: unknown) => parseBrowserMemorySaverSettings({ mode, keepActiveSites });
    expect(parse('maximum', ['a.test', 'a.test'])?.keepActiveSites).toEqual(['a.test']);
    expect(parse('unknown', [])).toBeNull();
    for (const values of [null, [null], ['https://example.org'], ['test/path'], Array(MAX_ACTIVE_SITES + 1).fill('a')]) {
      expect(parse('balanced', values)).toBeNull();
    }
  });
});
