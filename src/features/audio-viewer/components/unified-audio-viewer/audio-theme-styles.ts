import styled, { css, keyframes } from 'styled-components';
import { windowDiscStyles, windowPlayerStyles } from './window-player-styles';

const tide = keyframes`
  to { transform: translate(7%, -6%) rotate(-4deg) scale(1.12); }
`;

const drift = keyframes`
  to { transform: translate(-12%, 10%) scale(1.14); }
`;

const turn = keyframes`
  to { transform: rotate(1turn); }
`;

const reflect = keyframes`
  to { transform: rotate(14deg); opacity: 0.78; }
`;

const audioSurface = css`
  color-scheme: light;
  --audio-motion: paused;
  body[theme-mode='dark'] & { color-scheme: dark; }
  &[data-audio-moving='true'] { --audio-motion: running; }
`;

// The record and the idle/playing markers leave as soon as the viewer deactivates.
export const AudioBackdrop = styled.div`
  ${audioSurface}
  position: absolute;
  inset: 0;
  overflow: clip;
  isolation: isolate;
  pointer-events: none;
  z-index: -1;
  .audio-artwork-space {
    position: absolute;
    inset: 0 0 0 var(--side-panel-used-width, 0px);
    transition: left var(--side-panel-transition-duration) var(--side-panel-transition-easing);
    container: audio-viewer / size;
  }
  ${windowDiscStyles}
`;

// The window can briefly retain these colors without retaining any player UI.
export const AudioLighting = styled.div`
  ${audioSurface}
  position: absolute;
  inset: 0;
  overflow: clip;
  isolation: isolate;
  color: var(--audio-ambient-center, light-dark(#fff6da, #926d64));
  background-color: light-dark(#e8edf5, #11151f);
  background-image:
    radial-gradient(ellipse 35% 52% at 43% 27%, color-mix(in srgb, currentColor 52%, transparent), transparent),
    linear-gradient(155deg, light-dark(#e1ebf5, #22293a), transparent 61%),
    linear-gradient(0deg, light-dark(#fcf8f5, #0e111a), transparent 48%);
  transition: color 900ms ease, background-color 540ms ease;

  .audio-ambience {
    /* Each light interpolates its own color, including when the cover is missing. */
    --default-main: light-dark(#9be4f8, #165f8b);
    --default-edge: light-dark(#aaa5ed, #5b5195);
    position: absolute;
    inset: -12%;
    z-index: -1;
    pointer-events: none;
    color: var(--audio-ambient-main, color-mix(in srgb, var(--default-main) 75%, var(--audio-primary)));
    opacity: 0.85;
    background: radial-gradient(ellipse 48% 70% at 33% 28%, currentColor, transparent 95%);
    animation: ${tide} 26s ease-in-out infinite alternate;
    animation-play-state: var(--audio-motion);

    transition: color 900ms ease, opacity 540ms ease, filter 540ms ease;

    &::before, &::after {
      content: '';
      position: absolute;
      inset: 0;
      transition: color 900ms ease;
    }

    &::before {
      color: var(--audio-ambient-lower, color-mix(in srgb, light-dark(#efaebf, #9c4f72) 84%, var(--audio-secondary)));
      opacity: 0.78;
      background: radial-gradient(ellipse 43% 62% at 27% 74%, currentColor, transparent 92%);
    }

    &::after {
      color: var(--audio-ambient-edge, var(--default-edge));
      background:
        radial-gradient(ellipse 44% 60% at 88% 6%, color-mix(in srgb, currentColor 68%, transparent), transparent),
        radial-gradient(ellipse 46% 36% at 68% 94%, color-mix(in srgb, currentColor 70%, transparent), transparent);
      animation: ${drift} 19s ease-in-out infinite alternate;
      animation-play-state: var(--audio-motion);
    }
  }

  &[data-light-theme='vinyl'] {
    background-color: light-dark(#edeae7, #191a20);
    .audio-ambience:not(.lyrics-light) {
      opacity: 0.62;
      filter: saturate(0.72);
    }
  }

  /* Different gradient geometries cannot interpolate. Blend the two layouts. */
  .audio-ambience.lyrics-light {
    --default-main: light-dark(#90dbff, #153b73);
    --default-edge: light-dark(#93e3ea, #27799c);
    opacity: 0;
    background: radial-gradient(ellipse 60% 85% at 81% 30%, currentColor, transparent);
    &::before {
      opacity: 1;
      background: radial-gradient(ellipse at 15% 75%, currentColor, transparent 46%);
    }
    &::after {
      background: radial-gradient(ellipse at 57% 92%, currentColor, transparent 58%);
    }
  }

  &[data-light-theme='lyrics'] {
    .audio-ambience:not(.lyrics-light) { opacity: 0; --audio-motion: paused; }
    .audio-ambience.lyrics-light { opacity: 0.68; }
  }
  &:not([data-light-theme='lyrics']) .lyrics-light { --audio-motion: paused; }

  @media (prefers-reduced-motion: reduce) {
    &, .audio-ambience, .audio-ambience::before, .audio-ambience::after { transition: none; }
  }
`;

export const AudioArtwork = styled.div`
  position: relative;
  width: 100%;
  height: 100%;
  container: audio-art-space / size;
  display: grid;
  place-items: center end;
  transform: translateY(25px);

  .audio-art {
    width: min(82cqw, 84cqh, 354px);
    margin-inline-end: 4cqw;
    aspect-ratio: 1;
    position: relative;
  }

  .audio-cover.large {
    position: absolute;
    inset: 0;
    border-radius: 4%;
    box-shadow: 0 22px 45px -12px #0005, 0 4px 10px #0002;

    &.is-empty {
      background: color-mix(in srgb, var(--audio-primary) 12%, var(--app-bg));
      box-shadow: none;
    }
  }

  &[data-art-theme='cover'] .audio-cover.large {
    transition: transform 800ms cubic-bezier(0.22, 0.63, 0.32, 1);
  }

  &[data-art-theme='cover'][data-audio-moving='false'] .audio-cover.large {
    transform: scale(0.964);
  }

  /* The light stays in the room while the grooves and cover turn as one. */
  .audio-disc {
    position: absolute;
    inset: 0;
    overflow: clip;
    border-radius: 50%;
    background: radial-gradient(ellipse at 56% 48%, #262731 12%, #121419 78%, #282932);
    box-shadow: 0 14px 28px -4px #0005, 0 3px 6px #0004, inset 0 0 0 1px #ffffff55, inset 0 0 0 3px #06080e;
  }

  .audio-disc .audio-platter, .audio-disc::before {
    position: absolute;
    inset: 1%;
    border-radius: 50%;
  }

  .audio-disc .audio-platter {
    animation: ${turn} 32s linear infinite;
    animation-play-state: var(--audio-motion);
    background:
      repeating-radial-gradient(circle, transparent 0px, #ffffff13 0.7px, transparent 1.2px, #0003 1.9px, transparent 2.35px),
      radial-gradient(circle, transparent 52%, #05051099 52.7%, transparent 53% 59%, #000b 59.3%, transparent 60% 67%, #0008 67.6%, transparent 68.5%);
    &::after {
      content: '';
      position: absolute;
      inset: 1%;
      border-radius: 50%;
      background: conic-gradient(from -14deg, transparent, #eaf5ff70 9deg, transparent 23deg 146deg, #ffffffe0 147deg, transparent 148deg 291deg, #eaf5ff70 302deg, transparent 317deg);
      mask: radial-gradient(closest-side, transparent 98.5%, black 99% 99.6%, transparent);
    }
  }

  .audio-disc::before {
    content: '';
    background: conic-gradient(from 25deg, transparent, #c7e3ff55 12deg, transparent 37deg 63deg, #f7eff72b 98deg, transparent 120deg 177deg, #bed0e453 197deg, transparent 211deg 240deg, #f7f2ff33 272deg, transparent 304deg);
    animation: ${reflect} 9s ease-in-out infinite alternate;
    animation-play-state: var(--audio-motion);
  }

  .disc-spectrum {
    position: absolute;
    inset: -8%;
    pointer-events: none;
  }

  .audio-disc .audio-cover.large {
    inset: 18%;
    width: 64%;
    height: 64%;
    border-radius: 50%;
    box-shadow: 0 0 0 1px #070912ac, 0 0 0 3px #a6b2bc45, 0 0 0 5px #0009;
  }

  &[data-art-theme='vinyl'] {
    .audio-art { width: min(86cqw, 82cqh, 390px); }
  }

  &[data-art-theme='lyrics'] {
    position: absolute;
    inset: 0;
    overflow: clip;
    pointer-events: none;
    transform: none;

    .audio-art {
      position: absolute;
      top: 0;
      right: 0;
      transform: translate(30%, -32%);
      width: min(56cqw, 79cqh, 710px);
      margin: 0;
    }

    .audio-disc {
      color: var(--audio-record, #3975ce);
      transition: color 900ms ease;
      background: linear-gradient(153deg,
        color-mix(in srgb, currentColor 80%, transparent),
        color-mix(in srgb, currentColor 56%, #ffffff60) 35%,
        color-mix(in srgb, currentColor 74%, #00000036) 72%,
        color-mix(in srgb, currentColor 84%, #ffffff40));
      box-shadow: inset 0 0 0 2px currentColor, inset 0 0 0 5px #ffffff40,
        inset 0 0 0 8px #00000015, 0 16px 66px -27px color-mix(in srgb, currentColor 40%, transparent);
    }

    .audio-disc .audio-platter {
      background:
        repeating-radial-gradient(circle, #ffffff1f 0px, #ffffff25 0.8px, #00000021 1.2px, transparent 1.9px 2.4px),
        repeating-radial-gradient(circle, #ffffff19 0px, #fff1 2px, #00000011 3px, transparent 4px 9px),
        repeating-conic-gradient(from 34deg, #ffffff04 0deg, #00000009 2deg, #fff1 2.6deg, #ffffff03 7.1deg);
    }

    .audio-cover.large {
      inset: 19.5%;
      width: 61%;
      height: 61%;
      color: inherit;
      box-shadow: 0 0 0 2px #0002, 0 0 0 1.3cqw color-mix(in srgb, currentColor 85%, #0002);
    }
  }

  @container audio-viewer (max-width: 760px) {
    place-items: center;
    transform: none;

    &[data-art-theme='cover'] .audio-art,
    &[data-art-theme='vinyl'] .audio-art {
      width: min(85cqh, 92cqw);
      margin: 0;
    }

    &[data-art-theme='lyrics'] .audio-art { width: min(62cqw, 48cqh); }
  }

  @media (prefers-reduced-motion: reduce) {
    &[data-art-theme='cover'] .audio-cover.large,
    &[data-art-theme='lyrics'] .audio-disc { transition: none; }
  }
`;

export const audioThemeStyles = css`
  &.is-expanded {
    isolation: isolate;
    ${audioSurface}
    background: transparent;
    --audio-highlight: color-mix(in srgb, var(--audio-primary) 68%, var(--app-text));

    .audio-player-bar {
      background: color-mix(in srgb, light-dark(var(--app-bg-popover), #1b2030) var(--shell-panel-opacity, 57%), transparent);
      backdrop-filter: blur(22px) saturate(1.28);
    }

    .audio-player-bar, .expanded-spectrum {
      transition: var(--chrome-fade, none);
    }

    &[data-audio-idle='true'] :is(.audio-player-bar, .expanded-spectrum) {
      opacity: 0;
      translate: 0 7px;
      &, & * { pointer-events: none; }
    }

    .audio-dock-progress-track {
      stroke: light-dark(#ffffff90, #f8fcff26);
    }

    .time-display, .player-artist {
      color: var(--app-text-secondary);
    }
  }

  /* Standalone viewers have no workspace toolbar portal. */
  > .audio-theme-tools {
    position: absolute;
    top: 12px;
    right: 16px;
    z-index: 6;
    border-radius: 50%;
    background: color-mix(in srgb, var(--app-bg) 68%, transparent);
    backdrop-filter: blur(12px);
  }

  &[data-audio-theme='lyrics'] {
    .expanded-lyrics {
      grid-column: 1;
      grid-row: 1;
      padding-left: clamp(12px, 4cqw, 64px);
      width: calc(100% + 4cqw);
    }
  }

  @container audio-viewer (max-width: 760px) {
    &.is-expanded .expanded-player {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: clamp(122px, min(35cqw, 30cqh), 240px) minmax(176px, 1fr) 42px;
      gap: 14px;
      padding: 20px 24px 110px;
    }

    .expanded-lyrics {
      margin: 0;
      height: 100%;
      transform: none;
      gap: 6px;
    }

    &[data-audio-theme='lyrics'] {
      .expanded-player { grid-template-rows: clamp(76px, 22cqw, 132px) minmax(220px, 1fr); }
      .expanded-lyrics {
        width: 100%;
        grid-row: 2;
        padding-left: 0;
      }
      .expanded-title, .expanded-subtitle { max-width: 55%; }
    }
  }

  ${windowPlayerStyles}

  @media (prefers-reduced-motion: reduce) {
    .lyric-line { transition: none; }
  }
`;
