import styled from 'styled-components';
import book from '@/assets/images/folder-artwork/book.webp';
import cassette from '@/assets/images/folder-artwork/cassette.webp';
import cassetteLabel from '@/assets/images/folder-artwork/cassette-label.svg';
import comic from '@/assets/images/folder-artwork/comic.webp';
import folder from '@/assets/images/folder-artwork/folder.webp';
import gallery from '@/assets/images/folder-artwork/gallery.webp';
import record from '@/assets/images/folder-artwork/record.webp';
import tape from '@/assets/images/folder-artwork/tape.webp';
import tapeLabel from '@/assets/images/folder-artwork/tape-label.svg';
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
      > span {
        left: 14.89%; top: 31.277%; width: 64.2906%; height: 38.862%;
        mask-image: url("${tapeLabel}");
      }
    }
    img { object-position: 50% 60%; }
  }
`;

// The 118 × 86 illustration scales as one object, including the disc and the case.
export const SingleVideoArtwork = styled.span`
  display: block;
  position: relative;
  width: 100%;
  aspect-ratio: 118 / 86;
  container-type: inline-size;
  pointer-events: none;

  .artwork-stage {
    position: absolute;
    inset: 0;
    font-size: calc(100cqi / 118);
    filter: drop-shadow(0 1.5em 1.4em rgb(0 0 0 / 24%));
  }
  .artwork-stage span, .artwork-stage img, .video-case video {
    position: absolute;
    box-sizing: border-box;
  }
  img, .video-case video {
    display: block;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  img[hidden] { display: none; }

  .video-case {
    left: 9em; top: 22em; width: 54em; height: 58em;
    overflow: hidden;
    border: 1em solid #526177; border-left-width: 5em; border-radius: 2em;
    background: linear-gradient(145deg, #9aaec7, #425473);
    box-shadow: 1em 1em 1em #28344d66;
  }
  .video-case::after {
    content: '';
    position: absolute;
    inset: 0;
    box-shadow: inset 1em 0 0 #ffffff9c;
    background: linear-gradient(115deg, #eef6ff59, transparent 22% 63%, #f0f7ff26 65%, transparent 69%);
  }
  .optical-disc {
    width: 58em; height: 58em; left: 54em; top: 24em; border-radius: 50%;
    border: 1em solid #969ba7;
    background: conic-gradient(from 32deg, #88909d, #e0edf4 19deg, #94cfd6 30deg, #c8add4 40deg,
      #e1d4ad 49deg, #f6f8f7 59deg, #a4a9b2 90deg, #e4eaef 135deg, #8993a0 171deg,
      #c5e4e0 185deg, #dac5df 198deg, #f1e8c4 207deg, #f0f1f2 247deg, #9aa0ac 283deg, #d7e0e7 324deg, #88909d);
    mask: radial-gradient(circle, transparent 0 4em, black 4.6em);
  }
  .optical-disc::before {
    content: '';
    position: absolute;
    inset: 32%;
    border: 1em solid #8b93a0;
    border-radius: 50%;
    background: #e1e5e7b0;
    box-shadow: 0 0 0 1em #ffffffb3;
  }
`;
