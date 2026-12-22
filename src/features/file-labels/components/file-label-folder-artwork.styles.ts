import styled from 'styled-components';
import book from '@/assets/images/folder-artwork/book.webp';
import cassette from '@/assets/images/folder-artwork/cassette.webp';
import cassetteLabel from '@/assets/images/folder-artwork/cassette-label.svg';
import comic from '@/assets/images/folder-artwork/comic.webp';
import folder from '@/assets/images/folder-artwork/folder.webp';
import gallery from '@/assets/images/folder-artwork/gallery.webp';
import record from '@/assets/images/folder-artwork/record.webp';
import tape from '@/assets/images/folder-artwork/tape.webp';
import video from '@/assets/images/folder-artwork/video.webp';
import vinyl from '@/assets/images/folder-artwork/vinyl.webp';

// The 840 × 600 renders include the optical margins. Each print is the projected
// front face of its model, so the mount, binding and reel window stay exposed.
export const MediaArtwork = styled.span`
  display: block;
  position: relative;
  width: 100%;
  aspect-ratio: 7 / 5;
  pointer-events: none;
  background: center / 100% 100% no-repeat;
  filter: drop-shadow(0 1px 1px rgb(0 0 0 / 18%)) drop-shadow(0 3px 4px rgb(0 0 0 / 16%));

  > span {
    position: absolute;
    overflow: hidden;
    /* The physical frame supplies the corners instead of the thumbnail radius. */
    border-radius: .35%;
  }
  > span > img, > span > video, .file-label-video-poster {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  img[hidden] { display: none; }
  > span::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(142deg, rgb(255 251 239 / 9%), transparent 38%, rgb(17 19 39 / 9%));
    box-shadow: inset 0 1px 0 rgb(255 255 255 / 15%), inset 0 -1px 0 rgb(0 0 0 / 12%);
  }

  &[data-folder-tone='default'] {
    background-image: url("${folder}");
  }
  &[data-folder-tone='comic'] {
    background-image: url("${book}");
    > span { left: 28.1511%; top: 3.6614%; width: 44.834%; height: 85.1806%; }
    &[data-archive] {
      background-image: url("${comic}");
      > span { left: 40.8416%; top: 13.1057%; width: 40.9398%; height: 80.5106%; }
    }
    > span::after {
      background: linear-gradient(90deg, #12171e52, transparent 3%, #ffffff24 4%, #17172520 5%, transparent 6%),
        linear-gradient(135deg, #ffffff13, transparent 45%, #1416231f);
    }
  }
  &[data-folder-tone='gallery'] {
    background-image: url("${gallery}");
    > span { left: 24.5342%; top: 25.8711%; width: 55.4517%; height: 56.8435%; }
  }
  &[data-folder-tone='video'] {
    background-image: url("${video}");
    > span { left: 10.8845%; top: 26.8616%; width: 47.8785%; height: 64.6607%; }
  }
  &[data-folder-tone='audio'] {
    background-image: url("${record}");
    > span { left: 10.7701%; top: 14.629%; width: 56.3721%; height: 78.9502%; }
    &[data-archive] {
      background-image: url("${vinyl}");
      > span { left: 15.9838%; top: 18.8201%; width: 51.7305%; height: 72.474%; }
    }
  }
  &[data-folder-tone='asmr'] {
    background-image: url("${cassette}");
    > span {
      left: 13.5632%; top: 27.2763%; width: 72.8736%; height: 43.4461%;
      mask: url("${cassetteLabel}") center / 100% 100% no-repeat;
      border-radius: 1.76% / 4.09%;
    }
    &[data-archive] {
      background-image: url("${tape}");
      > span { left: 11.883%; top: 34.7857%; width: 64.8766%; height: 39.2163%; }
    }
    img { object-position: 50% 60%; }
  }
`;
