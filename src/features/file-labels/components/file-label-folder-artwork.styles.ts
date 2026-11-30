import styled from 'styled-components';

// The 118 × 86 illustration scales as one object, including the spines, shadows and grooves.
export const MediaArtwork = styled.span`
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
  .artwork-stage span, .artwork-stage img {
    position: absolute;
    box-sizing: border-box;
  }
  img {
    display: block;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  img[hidden] { display: none; }

  .book {
    --binding: #49665a;
    --jacket: #9abaad;
    left: 32em; top: 4em; width: 57em; height: 74em;
    transform-origin: 50% 60%;
  }
  .book::before {
    content: '';
    position: absolute;
    inset: 1em -3em -4em 1em;
    border: 1em solid var(--binding);
    border-bottom-width: 2em;
    border-radius: 2em 4em 4em 2em;
    background: repeating-linear-gradient(0deg, #e2dcc9 0 1em, #f5f1df 1em 2em);
  }
  .book-cover {
    inset: 0;
    overflow: hidden;
    background: linear-gradient(125deg, var(--jacket), var(--binding));
    border: 1em solid var(--binding);
    border-radius: 2em 3em 3em 2em;
  }
  .book-cover::after {
    content: '';
    position: absolute;
    inset: 0 auto 0 0;
    width: 6em;
    background: linear-gradient(90deg, #14281caa, transparent 45%, #f7ffe155 75%, transparent);
  }
  &[data-archive] .book { left: 32em; top: 13em; width: 54em; height: 65em; }
  &[data-archive] .book[data-layer='1'] {
    left: 23em; top: 7em; transform: rotate(-7deg);
    --binding: #546a76; --jacket: #a6c2c6;
  }
  &[data-archive] .book[data-layer='2'] {
    left: 42em; top: 6em; transform: rotate(8deg);
    --binding: #64634e; --jacket: #dad1af;
  }

  .record { inset: 0; transform-origin: 43em 72em; }
  .vinyl {
    left: 44em; top: 9em; width: 66em; height: 66em; border-radius: 50%;
    background: radial-gradient(circle, #e6c9a0 0 3%, #c47656 4% 26%, transparent 27%),
      repeating-radial-gradient(circle, transparent 0 2em, #b8b5ad38 2.5em 3em),
      conic-gradient(#191a1b, #62605c 45deg, #191a1b 70deg, #1b1a1c 170deg, #5b5653 220deg, #191a1b 260deg);
    box-shadow: inset 0 0 0 .75em #878582;
  }
  .record-sleeve {
    left: 10em; top: 6em; width: 72em; height: 72em; overflow: hidden;
    background: linear-gradient(140deg, #ebb190, #a46345);
    box-shadow: 1em 0 2em #2c201c55;
  }
  &[data-archive] .record-sleeve { left: 10em; top: 14em; width: 66em; height: 66em; }
  &[data-archive] .vinyl { left: 37em; top: 17em; width: 60em; height: 60em; }
  .record[data-layer='2'] { transform: translate(11em,-8em) rotate(6deg); }
  .record[data-layer='2'] .vinyl { left: 44em; transform: rotate(24deg); }
  .record[data-layer='2'] .record-sleeve { background: #75998f; }
  .record[data-layer='1'] { transform: translate(3em,-5em) rotate(-5deg); }
  .record[data-layer='1'] .vinyl { left: 42em; transform: rotate(-15deg); }
  .record[data-layer='1'] .record-sleeve { background: #c3ae82; }

  .video-case {
    left: 9em; top: 22em; width: 54em; height: 58em;
    overflow: hidden;
    border: 1em solid #526177; border-left-width: 5em; border-radius: 2em;
    background: linear-gradient(145deg, #9aaec7, #425473);
    box-shadow: 1em 1em 1em #28344d66;
  }
  .video-case[data-layer='2'] { left: 33em; top: 6em; transform: rotate(5deg); }
  .video-case[data-layer='1'] { left: 21em; top: 12em; transform: rotate(-2deg); }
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

  .cassette {
    left: 11em; top: 16em; width: 94em; height: 61em;
    border: 1em solid #8e666f; border-radius: 6em;
    background: linear-gradient(145deg, #d7b7b6, #996e79);
  }
  &[data-archive] .cassette { top: 23em; }
  .cassette[data-layer='2'] { transform: translate(6em, -10em); }
  .cassette[data-layer='1'] { transform: translate(3em, -5em); }
  .cassette-label {
    inset: 5em 6em 15em;
    overflow: hidden;
    border-radius: 2em;
    background: linear-gradient(145deg, #dfc3bd, #a37a88);
  }
  .cassette-label img { object-position: center 40%; }
  .reels {
    left: 16em; right: 16em; bottom: 2em; height: 14em;
    border-radius: 8em;
    background: radial-gradient(circle at 16% 50%, #4d3945 0 2em, #e4dad0 2.5em 5em, transparent 5.5em),
      radial-gradient(circle at 84% 50%, #4d3945 0 2em, #e4dad0 2.5em 5em, transparent 5.5em), #654e5b;
  }
  .cassette::after {
    content: '';
    position: absolute;
    bottom: 1em; left: 21em; right: 21em; height: 9em;
    background: #c69fa0;
    clip-path: polygon(10% 0,90% 0,100% 100%,0 100%);
  }

  .photo {
    left: 17em; top: 22em; width: 80em; height: 57em;
    overflow: hidden;
    border: 3em solid #f8f4ec;
    background: linear-gradient(145deg, #9db8bd, #586675);
    box-shadow: 0 1em 2em #23202855;
  }
  .photo[data-layer='2'] { left: 32em; top: 8em; transform: rotate(7deg); }
  .photo[data-layer='1'] { left: 9em; top: 14em; transform: rotate(-6deg); }
`;
