import { create } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { getFileLabelFolderArtwork } from './FileLabelFolderArtwork';
import { MediaArtwork, SingleVideoArtwork } from './file-label-folder-artwork.styles';

it.each([
  ['COMIC', 0], ['AUDIO', 0], ['ASMR', 0],
  ['GALLERY', 0], ['GALLERY', 1], ['COMIC', 1], ['ASMR', 1], ['VIDEO', 1], ['AUDIO', 1],
] as const)('keeps the %s (%i) binding when the front print changes or fails', (type, archive) => {
  const onError = vi.fn();
  const artwork = (url?: string) => <>{getFileLabelFolderArtwork(type, archive, url, onError)}</>;
  const renderer = create(artwork());
  const binding = renderer.root.findByType(MediaArtwork);
  expect(binding.props['data-archive']).toBe(archive === 1 ? true : undefined);
  expect(binding.props['data-folder-tone']).toBe(type.toLowerCase());
  expect(binding.findAllByType('img')).toHaveLength(0);
  renderer.update(artwork('front'));
  const target = { hidden: false };
  binding.findByType('img').props.onError({ currentTarget: target });
  expect(target.hidden).toBe(true);
  expect(onError).toHaveBeenCalledWith('front');
  renderer.update(artwork('fallback'));
  expect(binding.findByType('img').props.src).toBe('fallback');
  renderer.update(artwork());
  expect(binding.findAllByType('img')).toHaveLength(0);
  renderer.unmount();
});

it('keeps an individual video distinct from a collection', () => {
  const renderer = create(<>{getFileLabelFolderArtwork('VIDEO', 0, 'single')}</>);
  expect(renderer.root.findByType(SingleVideoArtwork).findByType('img').props.src).toBe('single');
  expect(renderer.root.findAllByType(MediaArtwork)).toHaveLength(0);
  renderer.unmount();
});

it('keeps an ordinary folder on the media baseline without mounting a cover', () => {
  const renderer = create(<>{getFileLabelFolderArtwork('DEF', 0, 'unused')}</>);
  const folder = renderer.root.findByType(MediaArtwork);
  expect(folder.props['data-folder-tone']).toBe('default');
  expect(folder.findAllByType('img')).toHaveLength(0);
  renderer.unmount();
});
