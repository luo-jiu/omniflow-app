import { create } from 'react-test-renderer';
import { expect, it } from 'vitest';
import { FileGridPaper } from './FileGridPaper';
import { FileLabelDocumentThumbnail } from './FileLabelDocumentThumbnail';

it.each([
  ['demo.mp4.ZiP', 'ZIP', true], ['sample.7z', '7Z', true], ['archive.tar.gz', 'GZ', true],
  ['file.bin', 'BIN', false], ['image.zip.png', 'PNG', false],
  ['main.c++', 'C++', false], ['core.H++', 'H++', false],
  ['.env', '', false], ['LICENSE', '', false], ['file.longextension', '', false],
] as const)('prints the final short extension and reserves the zipper for archives (%s)', (name, format, zipped) => {
  const renderer = create(<FileGridPaper name={name} />);
  expect(renderer.root.findAllByProps({ className: 'format' }).flatMap(node => node.children).join('')).toBe(format);
  expect(renderer.root.findAllByProps({ className: 'zipper' })).toHaveLength(zipped ? 1 : 0);
  renderer.unmount();
});

it('prints Markdown headings as text and keeps markup inert', () => {
  const preview = { kind: 'text' as const, lines: ['# Heading', '## Second', '<img src="external">'] };
  const renderer = create(<FileLabelDocumentThumbnail grid name="notes.md" preview={preview} />);
  expect(renderer.root.findByProps({ 'data-heading': 1 }).children).toEqual(['Heading']);
  expect(renderer.root.findByProps({ 'data-heading': 2 }).children).toEqual(['Second']);
  expect(renderer.root.findAllByType('img')).toHaveLength(0);
  renderer.update(<FileLabelDocumentThumbnail grid name="notes.txt" preview={preview} />);
  expect(renderer.root.findAllByProps({ className: 'document-line' })[0].children).toEqual(['# Heading']);
  renderer.unmount();
});

it('uses the wider table sample only in grid mode', () => {
  const preview = { kind: 'table' as const, rows: Array.from({ length: 16 }, () => ['a', 'b', 'c', 'd']) };
  const renderer = create(<FileLabelDocumentThumbnail grid preview={preview} />);
  expect(renderer.root.findAllByProps({ className: 'document-cell' })).toHaveLength(64);
  renderer.update(<FileLabelDocumentThumbnail preview={preview} />);
  expect(renderer.root.findAllByProps({ className: 'document-cell' })).toHaveLength(18);
  renderer.unmount();
});
