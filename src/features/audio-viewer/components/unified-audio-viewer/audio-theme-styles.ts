import { css, keyframes } from 'styled-components';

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

export const audioThemeStyles = css`
  &.is-expanded {
    isolation: isolate;
    color-scheme: light;
    --audio-paper: light-dark(#e8edf5, #11151f);
    background:
      linear-gradient(155deg, light-dark(#e1ebf5, #22293a), transparent 61%),
      linear-gradient(0deg, light-dark(#fcf8f5, #0e111a), transparent 48%),
      var(--audio-paper);
    --audio-highlight: color-mix(in srgb, var(--audio-primary) 68%, var(--app-text));
    --audio-motion: paused;

    .audio-player-bar {
      background: color-mix(in srgb, light-dark(var(--app-bg-popover), #1b2030) 57%, transparent);
      backdrop-filter: blur(22px) saturate(1.28);
    }

    .audio-dock-progress-track {
      stroke: light-dark(#ffffff90, #f8fcff26);
    }

    .time-display, .player-artist {
      color: var(--app-text-secondary);
    }
  }

  body[theme-mode='dark'] &.is-expanded {
    color-scheme: dark;
  }

  &[data-audio-moving='true'] {
    --audio-motion: running;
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

  .audio-ambience {
    /* Tint the backdrop independently of the brighter colors used for the spectrum. */
    --sky: color-mix(in srgb, light-dark(#9be4f8, #165f8b) 75%, currentColor);
    --violet: light-dark(#aaa5ed, #5b5195);
    position: absolute;
    inset: -12%;
    z-index: -1;
    pointer-events: none;
    color: var(--audio-primary);
    opacity: 0.85;
    background:
      radial-gradient(ellipse 42% 70% at 33% 28%, var(--sky), transparent 95%),
      radial-gradient(ellipse 44% 60% at 88% 6%, color-mix(in srgb, var(--violet) 54%, transparent), transparent);
    animation: ${tide} 26s ease-in-out infinite alternate;
    animation-play-state: var(--audio-motion);

    &, &::before {
      transition: color 900ms ease;
    }

    &::before, &::after {
      content: '';
      position: absolute;
      inset: 0;
    }

    &::before {
      --rose: color-mix(in srgb, light-dark(#efaebf, #9c4f72) 84%, currentColor);
      color: var(--audio-secondary);
      opacity: 0.67;
      background: radial-gradient(ellipse 38% 62% at 27% 74%, var(--rose), transparent 92%);
    }

    &::after {
      background:
        radial-gradient(ellipse 24% 38% at 44% 27%, light-dark(#fff6daa1, #926d64a1), transparent),
        radial-gradient(ellipse 46% 30% at 68% 94%, color-mix(in srgb, var(--sky) 64%, transparent), transparent);
      animation: ${drift} 19s ease-in-out infinite alternate;
      animation-play-state: var(--audio-motion);
    }
  }

  .expanded-cover-wrap {
    position: relative;
    width: 100%;
    height: 100%;
    container: audio-art-space / size;
    display: grid;
    place-items: center end;
    transform: translateY(25px);
  }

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

  &[data-audio-theme='cover'] .audio-cover.large {
    transition: transform 800ms cubic-bezier(0.22, 0.63, 0.32, 1);
  }

  &[data-audio-theme='cover'][data-audio-moving='false'] .audio-cover.large {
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

  &[data-audio-theme='vinyl'] {
    --audio-paper: light-dark(#edeae7, #191a20);
    .audio-ambience {
      opacity: 0.44;
      filter: saturate(0.66);
    }
    .audio-art { width: min(86cqw, 82cqh, 390px); }
  }

  &[data-audio-theme='lyrics'] {
    .audio-ambience {
      --sky: color-mix(in srgb, light-dark(#90dbff, #153b73) 75%, currentColor);
      --violet: light-dark(#93e3ea, #27799c);
      opacity: 0.68;
      background:
        radial-gradient(ellipse 60% 85% at 81% 30%, var(--sky), transparent),
        radial-gradient(ellipse at 47% 90%, var(--violet), transparent 62%);
      &::before {
        opacity: 1;
        background: radial-gradient(ellipse at 15% 75%, var(--rose), transparent 46%);
      }
    }

    .expanded-cover-wrap {
      position: absolute;
      inset: 0;
      overflow: clip;
      pointer-events: none;
      transform: none;
    }

    .audio-art {
      position: absolute;
      top: 0;
      right: 0;
      transform: translate(23%, -25%);
      width: min(56cqw, 79cqh, 710px);
      margin: 0;
    }

    .audio-disc {
      background: linear-gradient(153deg,
        color-mix(in srgb, var(--audio-primary) 80%, transparent),
        #7798e2a8 35%, #2466cab5 72%, #527dd8d4);
      box-shadow: inset 0 0 0 2px #4173c4ab, inset 0 0 0 5px #d8eeff40, inset 0 0 0 8px #336ba460, 0 16px 66px -27px #073c8c78;
    }

    .audio-disc .audio-platter {
      background:
        repeating-radial-gradient(circle, #d0e4ff1f 0px, #e5f5ff25 0.8px, #18519b23 1.2px, transparent 1.9px 2.4px),
        repeating-radial-gradient(circle, #d0e4ff19 0px, #fff1 2px, #18519b11 3px, transparent 4px 9px),
        repeating-conic-gradient(from 34deg, #edf8ff04 0deg, #21437909 2deg, #fff1 2.6deg, #ffffff03 7.1deg);
    }

    .audio-cover.large {
      inset: 19.5%;
      width: 61%;
      height: 61%;
      box-shadow: 0 0 0 2px #3864ad74, 0 0 0 1.3cqw #356fc1bb;
    }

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

    .expanded-cover-wrap {
      place-items: center;
      transform: none;
    }

    &[data-audio-theme='cover'] .audio-art,
    &[data-audio-theme='vinyl'] .audio-art {
      width: min(85cqh, 92cqw);
      margin: 0;
    }

    .expanded-lyrics {
      margin: 0;
      height: 100%;
      transform: none;
      gap: 6px;
    }

    &[data-audio-theme='lyrics'] {
      .expanded-player { grid-template-rows: clamp(76px, 22cqw, 132px) minmax(220px, 1fr); }
      .audio-art { width: min(62cqw, 48cqh); }
      .expanded-lyrics {
        width: 100%;
        grid-row: 2;
        padding-left: 0;
      }
      .expanded-title, .expanded-subtitle { max-width: 55%; }
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .audio-ambience, .audio-ambience::before,
    &[data-audio-theme='cover'] .audio-cover.large, .lyric-line {
      transition: none;
    }
  }
`;
