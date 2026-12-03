import path from 'node:path';
import os from 'node:os';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

import {
  STAGED_FILE_NAME_MAX_BYTES,
  isPathInsideAllowedRoots,
  normalizeStagedFileName,
  resolveStagedMediaOutput,
  resolveTempImportStagingRoot,
} from './stagedFilePolicy';

describe('staged file policy', () => {
  it('reveals only a generated job file and keeps its original bytes available for recovery', async () => {
    const temp = await mkdtemp(path.join(os.tmpdir(), 'omniflow-recovery-'));
    try {
      const job = path.join(resolveTempImportStagingRoot(temp), 'job-qwerty');
      const media = path.join(job, 'finished.mp4');
      await mkdir(job, { recursive: true });
      await writeFile(media, 'finished');
      expect(await resolveStagedMediaOutput(temp, media)).toBe(await realpath(media));
      expect(await resolveStagedMediaOutput(temp, path.join(job, 'missing.mp4'))).toBeNull();
      expect(await resolveStagedMediaOutput(temp, job)).toBeNull();
      const outside = path.join(temp, 'unrelated');
      await writeFile(outside, 'other');
      expect(await resolveStagedMediaOutput(temp, outside)).toBeNull();
      if (process.platform !== 'win32') {
        const link = path.join(job, 'link.mp4');
        await symlink(outside, link);
        expect(await resolveStagedMediaOutput(temp, link)).toBeNull();
      }
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  });
  it('accepts files from either controlled staging root', () => {
    const temporaryRoot = path.resolve('/tmp/omniflow-import-staging');
    const textRoot = path.resolve('/Users/test/Library/Application Support/omniflow/text-file-staging');

    expect(isPathInsideAllowedRoots(path.join(temporaryRoot, 'job', 'image.png'), [temporaryRoot, textRoot])).toBe(true);
    expect(isPathInsideAllowedRoots(path.join(textRoot, 'job', 'lyrics.qrc.xml'), [temporaryRoot, textRoot])).toBe(true);
    expect(isPathInsideAllowedRoots('/Users/test/private.txt', [temporaryRoot, textRoot])).toBe(false);
  });

  it('keeps the extension while limiting UTF-8 filename bytes', () => {
    const fileName = normalizeStagedFileName(`${'歌'.repeat(160)}.qrc.xml`, 'lyrics.qrc.xml');

    expect(fileName.endsWith('.qrc.xml')).toBe(true);
    expect(Buffer.byteLength(fileName, 'utf8')).toBeLessThanOrEqual(STAGED_FILE_NAME_MAX_BYTES);
  });

  it('derives the shared temporary import root', () => {
    expect(resolveTempImportStagingRoot('/tmp')).toBe(path.resolve('/tmp/omniflow-import-staging'));
  });
});
