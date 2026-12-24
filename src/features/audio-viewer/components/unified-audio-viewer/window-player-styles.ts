import { css } from 'styled-components';
import { WORKSPACE_HEADER_HEIGHT } from '@/components/ui/workspace-scroll-fade';

// Both layers measure the same pane. Only the foreground, single-pane player
// can expand into the space vacated by the fading sidebar and controls.
const stageGeometry = css`
  --stage-width: 100cqw;
  /* Leave room for a line of lyrics as the pane narrows. */
  --lyrics-disc: min(
    clamp(0.54 * var(--stage-width), var(--stage-width) - 250px, 0.7 * var(--stage-width)),
    60vw, 94vh, 960px
  );
  --stage-motion: 340ms cubic-bezier(0.2, 0.75, 0.25, 1);

  .is-side-panel-resizing & { --stage-motion: 0s; }
  &:is([data-workspace-idle], [data-audio-idle]) {
    --stage-width: 100vw;
    --stage-motion: 580ms cubic-bezier(0.4, 0, 0.2, 1) 220ms;
  }

  @media (max-height: 400px) {
    &:not([data-workspace-idle], [data-audio-idle]) { --lyrics-disc: min(54cqw, 44vh, 120px); }
  }

  @media (prefers-reduced-motion: reduce) {
    &, &:is([data-workspace-idle], [data-audio-idle]) { --stage-motion: 0s; }
  }
`;

export const windowDiscStyles = css`
  &[data-backdrop-theme='lyrics'] {
    ${stageGeometry}
    .audio-artwork-space [data-art-theme='lyrics'] {
      overflow: visible;
      .audio-art {
        width: var(--lyrics-disc);
        transform: translate(36%, -32%);
        transition: width var(--stage-motion);
      }
    }
  }
`;

// On narrow screens only the heading sits alongside the disc.
const stackedLyrics = css`
  right: var(--lyrics-inset);
  top: max(var(--stage-top), calc(0.68 * var(--lyrics-disc) - 32px));
  .expanded-title, .expanded-subtitle { max-width: 54%; }
`;

const cornerDiscLayout = css`
  &[data-window-player='lyrics'] {
    --lyrics-inset: clamp(20px, 7cqw, 96px);
    &[data-audio-idle] { --lyrics-inset: clamp(20px, 9.5vw, 180px); }
    .expanded-lyrics {
      left: calc(100vw - var(--stage-width) + var(--lyrics-inset));
      right: calc(0.64 * var(--lyrics-disc) + clamp(16px, 0.04 * var(--stage-width), 72px));
    }
    @container audio-viewer (max-width: 460px) {
      &:not([data-audio-idle]) .expanded-lyrics { ${stackedLyrics} }
    }
    @media (max-width: 460px) {
      &[data-audio-idle] .expanded-lyrics { ${stackedLyrics} }
    }
  }
`;

const sideBySideLayout = css`
  &:is([data-window-player='cover'], [data-window-player='vinyl']) {
    --stage-inset: max(20px, 0.05 * var(--stage-width), 0.5 * var(--stage-width) - 720px);
    --lyric-column: clamp(0.46 * var(--stage-width), 270px, 0.58 * var(--stage-width));
    .expanded-cover-wrap {
      position: fixed;
      left: calc(100vw - var(--stage-width) + var(--stage-inset));
      right: calc(var(--lyric-column) + 0.08 * var(--stage-width));
      top: var(--stage-top);
      bottom: var(--stage-bottom);
      width: auto;
      height: auto;
      place-items: center;
      transform: none;
      transition: inset var(--stage-motion);

      .audio-art {
        width: min(94cqw, 90cqh, 540px);
        margin: 0;
      }
      &[data-art-theme='vinyl'] .audio-art {
        /* Keep the entire ring, including the spectrum peaks, in the artwork area. */
        width: min(86cqw, 86cqh, 510px);
      }
    }
    .expanded-lyrics {
      left: calc(100vw - var(--lyric-column));
      right: var(--stage-inset);
    }

    /* Keep the same axis through both directions of the transition. Switching
       from stacked to side-by-side mid-flight would sweep the art over the text. */
    @media (max-width: 660px) and (min-height: 600px) {
      --art-row: min(42cqw, 28vh, 240px);
      &[data-audio-idle] { --art-row: min(54vw, 35vh, 300px); }
      .expanded-cover-wrap {
        right: var(--stage-inset);
        bottom: calc(100vh - var(--stage-top) - var(--art-row));
      }
      .expanded-lyrics {
        left: calc(100vw - var(--stage-width) + var(--stage-inset));
        top: calc(var(--stage-top) + var(--art-row) + 12px);
      }
    }

    @media (max-height: 400px) {
      .lyric-line.is-focus { font-size: clamp(16px, 4.5vw, 20px); line-height: 1.3; }
    }
  }

  /* The horizontal spectrum stays with the dock while both fade away. */
  &[data-window-player='cover'] {
    --spectrum-height: clamp(28px, 7vh, 72px);
    &:not([data-audio-idle]) { --stage-bottom: calc(116px + var(--spectrum-height)); }
    .expanded-spectrum {
      position: absolute;
      left: 50%;
      bottom: 108px;
      transform: translateX(-50%);
      height: var(--spectrum-height);
      pointer-events: none;
    }
    @media (max-height: 400px) and (max-width: 760px) {
      --spectrum-height: 16px;
      &:not([data-audio-idle]) { --stage-bottom: 112px; }
      .expanded-spectrum { bottom: 92px; }
    }
  }
`;

export const windowPlayerStyles = css`
  &[data-window-player] {
    ${stageGeometry}
    --stage-bottom: 112px;
    --stage-top: max(calc(var(--workspace-header-height, ${WORKSPACE_HEADER_HEIGHT}px) + 12px), 14vh);

    .expanded-player {
      grid-template: 1fr / 1fr;
      padding: 0;
    }
    .expanded-lyrics {
      position: fixed;
      align-self: stretch;
      top: var(--stage-top);
      bottom: var(--stage-bottom);
      width: auto;
      height: auto;
      max-height: none;
      padding: 0;
      margin: 0;
      transform: none;
      gap: 8px;
      transition: inset var(--stage-motion);
    }
    .expanded-title, .expanded-subtitle {
      max-width: 100%;
      transition: max-width var(--stage-motion);
    }
    .expanded-title { font-size: clamp(22px, 2.2vw, 32px); }
    .expanded-subtitle { font-size: clamp(14px, 1.45vw, 19px); }
    .lyrics-stage { overflow-anchor: none; }

    &[data-audio-idle] {
      --stage-bottom: 5vh;
      --stage-top: max(38px, 8.5vh);
    }

    /* In a short detached window the dock already shows the title and artist. */
    @media (max-height: 400px) {
      .expanded-lyrics { gap: 0; }
      .expanded-title, .expanded-subtitle {
        max-height: 42px;
        transition: max-height var(--stage-motion), opacity var(--stage-motion);
      }
      &:not([data-audio-idle]) :is(.expanded-title, .expanded-subtitle) {
        max-height: 0;
        opacity: 0;
      }
    }
  }

  ${cornerDiscLayout}
  ${sideBySideLayout}
`;
