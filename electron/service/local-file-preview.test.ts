import { chmod, link, mkdir, mkdtemp, open, readFile, readdir, rename, rm, stat, symlink, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LOCAL_TEXT_COPY_BYTES, LOCAL_TEXT_EDITOR_BYTES } from '../../src/shared/local-file-preview';
import { handleLocalFilePreview, openLocalFilePreview, releaseLocalFilePreview, releaseWindowPreviews, saveLocalText, stageLocalPreview } from './local-file-preview';

function workspace(url = 'https://app.test/#/libraries') {
  return { mainFrame: { url }, isDestroyed: () => false } as Electron.WebContents;
}
const owner = workspace();
const other = workspace();
let root: string;
async function sample(name: string, bytes = '0123456789', host = owner) {
  const file = path.join(root, name);
  await writeFile(file, bytes);
  return openLocalFilePreview(host, file);
}
function fromApp(url: string, init?: RequestInit) {
  return handleLocalFilePreview(Object.assign(new Request(url, init), { initiatorOrigin: 'https://app.test' }));
}
function request(url: string, range?: string, method = 'GET') {
  return fromApp(url, { method, headers: range ? { Range: range } : {} });
}
beforeEach(async () => { root = await mkdtemp(path.join(os.tmpdir(), 'of-preview-')); });
afterEach(async () => {
  releaseWindowPreviews(owner);
  releaseWindowPreviews(other);
  await rm(root, { recursive: true, force: true });
});

describe('local text editing', () => {
  async function selected(bytes = 'initial', name = '编辑 #1.md') {
    const file = path.join(root, name);
    await writeFile(file, bytes);
    if (process.platform !== 'win32') await chmod(file, 0o750);
    return { file, ...await openLocalFilePreview(owner, file, true) };
  }

  it('preserves BOM, line endings and mode through successive saves on one URL', async () => {
    const before = '你好\r\nfirst\n';
    const { url, file, editable } = await selected('\uFEFF' + before);
    expect(editable).toBe(true);
    expect(await saveLocalText(owner, url, before, 'x\r\ny')).toBe('saved');
    expect(await readFile(file, 'utf8')).toBe('\uFEFFx\r\ny');
    expect(await (await request(url)).text()).toBe('x\r\ny');
    expect((await request(url, undefined, 'HEAD')).headers.get('Content-Length')).toBe('7');
    expect(await saveLocalText(owner, url, 'x\r\ny', '')).toBe('saved');
    expect(await readFile(file, 'utf8')).toBe('\uFEFF');
    expect(await saveLocalText(owner, url, '', '最后')).toBe('saved');
    expect(await readFile(file, 'utf8')).toBe('\uFEFF最后');
    if (process.platform !== 'win32') expect((await stat(file)).mode & 0o777).toBe(0o750);
    expect(await readdir(root)).toHaveLength(1);
  });

  it('requires a live, selected URL and a valid bounded UTF-8 editor buffer', async () => {
    const { url, file } = await selected('');
    const passive = await openLocalFilePreview(owner, file);
    for (const invalid of [passive.url, file, url + '?path=other', null]) {
      expect(await saveLocalText(owner, invalid, '', 'update')).toBe('readonly');
    }
    expect(await saveLocalText(other, url, '', 'update')).toBe('readonly');
    expect(await saveLocalText(owner, url, '', 'x\0')).toBe('failed');
    expect(await saveLocalText(owner, url, '', '\uD800')).toBe('failed');
    expect(await saveLocalText(owner, url, null, 'test')).toBe('failed');
    expect(await saveLocalText(owner, url, '', '文'.repeat(LOCAL_TEXT_EDITOR_BYTES / 2))).toBe('large');
    expect(await readFile(file, 'utf8')).toBe('');
    expect(await saveLocalText(owner, url, '', 'x')).toBe('saved');
    releaseWindowPreviews(owner);
    expect(await saveLocalText(owner, url, 'x', 'update')).toBe('readonly');
    expect(await readFile(file, 'utf8')).toBe('x');
  });

  it('does not grant writes for binary, oversized or non-text previews', async () => {
    for (const [name, bytes] of [['binary.txt', Buffer.of(0xff)], ['empty.js', 'x\0'], ['big.md', 'x'.repeat(LOCAL_TEXT_EDITOR_BYTES + 1)],
      ['sample.pdf', 'pdf'], ['data.xlsx', 'excel']] as const) {
      const file = path.join(root, name);
      await writeFile(file, bytes);
      const source = await openLocalFilePreview(owner, file, true);
      expect(source.editable).toBeUndefined();
      expect(await saveLocalText(owner, source.url, '', 'oops')).toBe('readonly');
    }
  });

  it('rejects stale contents, external writes, deletion and replacement by a different file', async () => {
    const { url, file } = await selected();
    expect(await saveLocalText(owner, url, 'stale', 'update')).toBe('conflict');
    await writeFile(file, 'outside');
    expect(await saveLocalText(owner, url, 'initial', 'update')).toBe('conflict');
    expect(await readFile(file, 'utf8')).toBe('outside');
    const second = await openLocalFilePreview(owner, file, true);
    await unlink(file);
    expect(await saveLocalText(owner, second.url, 'outside', 'update')).toBe('conflict');
    await writeFile(file, 'outside');
    expect(await saveLocalText(owner, second.url, 'outside', 'update')).toBe('conflict');
    expect(await readFile(file, 'utf8')).toBe('outside');
    expect(await readdir(root)).toHaveLength(1);
  });

  it('permits at most one workspace to commit against a shared version', async () => {
    const { url, file } = await selected();
    const peer = await openLocalFilePreview(other, file, true);
    const result = await Promise.all([
      saveLocalText(owner, url, 'initial', 'alpha'),
      saveLocalText(other, peer.url, 'initial', 'beta'),
    ]);
    expect(await readFile(file, 'utf8')).toBe(result[0] === 'saved' ? 'alpha' : 'beta');
    expect(result.sort()).toEqual(['conflict', 'saved']);
  });

  it.skipIf(process.platform === 'win32')('keeps read-only files and symlinks intact, including during copy', async () => {
    const { file } = await selected();
    const alias = path.join(root, 'link.md');
    const copy = path.join(root, 'copy.md');
    await symlink(file, alias);
    await chmod(file, 0o400);
    for (const target of [file, alias]) {
      const { url, editable } = await openLocalFilePreview(owner, target, true);
      expect(editable).toBe(false);
      expect(await saveLocalText(owner, url, 'initial', 'edit')).toBe('readonly');
      expect(await saveLocalText(owner, url, undefined, 'edit', async () => file)).toBe('conflict');
      expect(await saveLocalText(owner, url, undefined, 'edit', async () => copy)).toBe('saved');
    }
    expect(await readFile(alias, 'utf8')).toBe('initial');
    expect(await readFile(copy, 'utf8')).toBe('edit');
  });

  it('disallows linked destinations and never rebinds the original to its copy', async () => {
    const { url, file } = await selected('\uFEFFinitial');
    const alias = path.join(root, 'link.md');
    await link(file, alias);
    const linked = await openLocalFilePreview(owner, alias, true);
    expect(linked.editable).toBe(false);
    expect(await saveLocalText(owner, url, undefined, 'copy', async () => alias)).toBe('conflict');
    await unlink(alias);
    await unlink(file);
    expect(await saveLocalText(owner, url, undefined, 'copy', async () => file)).toBe('conflict');
    expect(await saveLocalText(owner, url, undefined, 'x'.repeat(LOCAL_TEXT_COPY_BYTES), async () => alias)).toBe('large');
    const content = 'y'.repeat(LOCAL_TEXT_EDITOR_BYTES);
    expect(await saveLocalText(owner, url, undefined, content, async () => alias)).toBe('saved');
    expect(await readFile(alias, 'utf8')).toBe('\uFEFF' + content);
    expect(await saveLocalText(owner, url, 'initial', 'edit')).toBe('conflict');
    expect(await readdir(root)).toEqual(['link.md']);
  });
});

describe('local preview streams', () => {
  it('keeps the original bytes and private path out of the URL and renders code as plain text', async () => {
    const source = await sample('你好 #1.html', '<script>你好</script>');
    const second = await openLocalFilePreview(other, path.join(root, source.name));
    expect(source).toEqual({ name: '你好 #1.html', type: 'text', url: expect.stringMatching(/^omniflow-local-file:\/\/preview\/[0-9a-f]{64}\.txt$/), size: 23 });
    expect(second.url).not.toBe(source.url);
    const response = await request(source.url);
    expect(response.headers.get('Content-Type')).toContain('text/plain');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(await response.text()).toBe('<script>你好</script>');
    await releaseLocalFilePreview(other, source.url);
    expect((await request(source.url, undefined, 'HEAD')).status).toBe(200);
    releaseWindowPreviews(owner);
    expect((await request(source.url)).status).toBe(404);
    expect(await (await request(second.url)).text()).toBe('<script>你好</script>');
    expect(await readFile(path.join(root, source.name), 'utf-8')).toBe('<script>你好</script>');
  });

  it('serves local workbooks as XLSX with range support', async () => {
    const book = await sample('table.XLSX', 'PK1234');
    expect(book.type).toBe('spreadsheet');
    const response = await request(book.url, 'bytes=0-1');
    expect(response.headers.get('Content-Type')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(await response.text()).toBe('PK');
  });

  it('distinguishes TypeScript from a binary MPEG transport stream without changing the extension table', async () => {
    const code = await sample('demo.ts', 'const name = "示例";');
    const video = await sample('stream.ts', 'G\0\0');
    expect(code.type).toBe('text');
    expect(video.type).toBe('video');
    expect((await request(video.url, undefined, 'HEAD')).headers.get('Content-Type')).toBe('video/mp2t');
  });

  it('handles sparse files, HEAD and single byte ranges without reading through the prefix', async () => {
    const file = path.join(root, 'movie.mp4');
    const handle = await open(file, 'w');
    // New files on Windows need not support sparse allocation by default.
    const offset = (process.platform === 'win32' ? 2 ** 26 : 2 ** 32) + 7;
    try { await handle.write('tail', offset); } finally { await handle.close(); }
    const source = await openLocalFilePreview(owner, file);
    expect(source).toMatchObject({ type: 'video', size: offset + 4 });
    const head = await request(source.url, undefined, 'HEAD');
    expect(head.body).toBeNull();
    expect(head.headers.get('Content-Length')).toBe(String(offset + 4));
    expect(head.headers.get('Accept-Ranges')).toBe('bytes');
    expect(head.headers.get('Content-Type')).toBe('video/mp4');
    for (const range of [`bytes=${offset}-`, 'bytes=-4', `bytes=${offset}-${offset + 11}`]) {
      const response = await request(source.url, range);
      expect(response.status).toBe(206);
      expect(response.headers.get('Content-Range')).toBe(`bytes ${offset}-${offset + 3}/${offset + 4}`);
      expect(response.headers.get('Content-Length')).toBe('4');
      expect(await response.text()).toBe('tail');
    }
  });

  it('handles bounded, overlapping, empty, and unsatisfiable requests', async () => {
    const { url } = await sample('audio.mp3');
    const ranges = ['bytes=0-0', 'bytes=4-6', 'bytes=3-5', 'bytes=-25'];
    expect(await Promise.all(ranges.map(async range => (await request(url, range)).text()))).toEqual(['0', '456', '345', '0123456789']);
    for (const range of ['bytes=10-', 'bytes=5-1', 'bytes=0-1,3-4', 'bytes=-0', 'bytes=-', 'bytes=9007199254740992-']) {
      const response = await request(url, range);
      expect(response.status).toBe(416);
      expect(response.headers.get('Content-Range')).toBe('bytes */10');
    }
    const empty = await sample('empty.txt', '');
    expect(await (await request(empty.url)).text()).toBe('');
    expect((await request(empty.url, 'bytes=0-')).status).toBe(416);
  });

  it('rejects forged paths, foreign senders, methods and unknown sources', async () => {
    const { url } = await sample('private.md');
    for (const value of [url + '/foo', url + '?path=secret', 'omniflow-local-file://preview/etc/passwd']) {
      expect((await request(value)).status).toBe(404);
    }
    const wrong = Object.assign(new Request(url), { initiatorOrigin: 'https://other.test' });
    expect((await handleLocalFilePreview(wrong)).status).toBe(403);
    expect((await handleLocalFilePreview(new Request(url))).status).toBe(403);
    expect((await fromApp(url, { headers: { Origin: 'https://other.test' } })).status).toBe(403);
    expect((await request(url, undefined, 'POST')).status).toBe(405);
    const directory = path.join(root, 'folder.txt');
    await mkdir(directory);
    for (const invalid of [null, 'relative.txt', path.join(root, 'missing.md'), directory, 'abc\0.txt', path.join(root, 'unknown.exe')]) {
      await expect(openLocalFilePreview(owner, invalid)).rejects.toThrow();
    }
  });

  it('aborts outstanding readers on release and allows independent requests after cancel', async () => {
    const { url } = await sample('image.jpg', 'a'.repeat(1024 * 1024));
    const abort = new AbortController();
    const response = await fromApp(url, { signal: abort.signal });
    const reader = response.body!.getReader();
    const chunk = await reader.read();
    expect(chunk.value!.length).toBeLessThan(1024 * 1024);
    abort.abort();
    await expect(reader.read()).rejects.toThrow();
    await (await request(url)).body!.cancel();
    const otherReader = (await request(url)).body!.getReader();
    expect((await otherReader.read()).done).toBe(false);
    await releaseLocalFilePreview(owner, url);
    await expect(otherReader.read()).rejects.toThrow();
    expect((await request(url)).status).toBe(404);
  });

  it('pins the original descriptor, refuses changed bytes and limits staging to matching owners and types', async () => {
    const { url } = await sample('source.pdf', '%PDF-1.4');
    const source = path.join(root, 'source.pdf');
    const moved = path.join(root, 'moved.pdf');
    await rename(source, moved);
    await writeFile(source, 'replacement');
    expect(await (await request(url)).text()).toBe('%PDF-1.4');
    const output = path.join(root, 'copy.pdf');
    await expect(stageLocalPreview(other, url, 'pdf', output)).rejects.toThrow();
    await expect(stageLocalPreview(owner, url, 'heic', output)).rejects.toThrow();
    await stageLocalPreview(owner, url, 'pdf', output);
    expect(await readFile(output, 'utf-8')).toBe('%PDF-1.4');
    await writeFile(moved, 'edited');
    expect((await request(url)).status).toBe(410);
  });
});
