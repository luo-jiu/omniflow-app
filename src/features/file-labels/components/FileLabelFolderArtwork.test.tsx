import { create } from 'react-test-renderer';
import { expect, it, vi } from 'vitest';
import { getFileLabelFolderArtwork } from './FileLabelFolderArtwork';

it.each(['GALLERY', 'VIDEO'])('paints up to three distinct covers with the primary cover in front for %s', type => {
  const artwork = (urls: string[]) => <>{getFileLabelFolderArtwork(type, 1, urls)}</>;
  const renderer = create(artwork(['front', 'back', 'back', 'third', 'fourth']));
  const images = () => renderer.root.findAllByType('img').map(image => image.props.src);
  expect(images()).toEqual(['third', 'back', 'front']);
  renderer.update(artwork(['only-cover']));
  expect(images()).toEqual(['only-cover']);
  renderer.update(artwork([]));
  expect(images()).toEqual([]);
  renderer.unmount();
});

it('reports a failed cover by URL while its jacket remains visible', () => {
  const onError = vi.fn();
  const renderer = create(<>{getFileLabelFolderArtwork('COMIC', 1, ['cover'], onError)}</>);
  const target = { hidden: false };
  renderer.root.findByType('img').props.onError({ currentTarget: target });
  expect(target.hidden).toBe(true);
  expect(onError).toHaveBeenCalledWith('cover');
  expect(renderer.root.findAllByProps({ className: 'book' })).toHaveLength(3);
  renderer.unmount();
});

it('prints each ASMR thumbnail on a tape and keeps a blank label for missing artwork', () => {
  const artwork = (archive: number, urls: string[]) => <>{getFileLabelFolderArtwork('ASMR', archive, urls)}</>;
  const renderer = create(artwork(0, ['front', 'second']));
  const labels = () => renderer.root.findAllByProps({ className: 'cassette-label' })
    .map(label => label.findAllByType('img').map(image => image.props.src));
  expect(labels()).toEqual([['front']]);
  renderer.update(artwork(1, ['front', 'second', 'second', 'third', 'fourth']));
  expect(labels()).toEqual([['third'], ['second'], ['front']]);
  renderer.update(artwork(1, ['front']));
  expect(labels()).toEqual([[], [], ['front']]);
  renderer.update(artwork(0, []));
  expect(labels()).toEqual([[]]);
  renderer.unmount();
});
