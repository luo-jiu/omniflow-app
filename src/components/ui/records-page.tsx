import { useId } from 'react';

type RecordsKind = 'transfer' | 'trash';

// Keep the paper, folds and flight path legible on custom backgrounds and in both shells.
export function RecordsArt({ kind }: { kind: RecordsKind }) {
  const id = useId();
  const fill = 'url(#' + id + ')';
  return (
    <svg className="records-art" viewBox="0 0 252 112" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2=".75" y2="1">
          <stop stopColor="currentColor" stopOpacity=".36" />
          <stop offset="1" stopColor="currentColor" stopOpacity=".9" />
        </linearGradient>
      </defs>
      <g stroke="currentColor" strokeWidth="1.4">
        <path d="M9 78C37 47 56 86 104 63S218 44 237 76" strokeDasharray="2 5" opacity=".32" />
        <path d="M70 14v10m-5-5h10m142 59v8m-4-4h8M22 49v6m-3-3h6" opacity=".48" />
      </g>
      <ellipse cx="131" cy="96" rx="79" ry="6" fill="currentColor" opacity=".08" />
      {kind === 'transfer' ? <>
        <g transform="translate(40 35) rotate(-7 35 30)">
          <path d="M2 7Q2 1 9 1H27L36 9H65Q71 9 71 16V52Q71 58 65 58H8Q2 58 2 52Z" fill="currentColor" opacity=".64" />
          <g transform="rotate(16 36 31)">
            <rect x="16" y="0" width="49" height="47" rx="4" fill="var(--app-panel)" stroke="currentColor" strokeOpacity=".22" />
            <path d="M24 9h19m-19 6h32" stroke="currentColor" opacity=".36" strokeWidth="2.5" />
          </g>
          <path d="M2 22Q2 17 8 17H29L37 23H70Q76 23 75 29L71 53Q70 59 64 59H9Q3 59 3 53Z" fill="var(--app-panel)" />
          <path d="M2 22Q2 17 8 17H29L37 23H70Q76 23 75 29L71 53Q70 59 64 59H9Q3 59 3 53Z" fill={fill} />
        </g>
        <path d="M91 78C142 90 159 43 140 48C113 56 139 98 188 45" stroke="currentColor" strokeWidth="1.7" opacity=".76" strokeDasharray="3 5" />
        <g transform="translate(163 7) rotate(6 32 30)">
          <path d="M0 27L65 1L48 57L27 41L18 50L16 34Z" fill="var(--app-panel)" />
          <path d="M0 27L65 1L16 34Z" fill="currentColor" opacity=".36" />
          <path d="M16 34L65 1L18 50Z" fill="currentColor" opacity=".86" />
          <path d="M18 50L23 37L30 40Z" fill="currentColor" />
          <path d="M23 37L65 1L48 57Z" fill={fill} />
        </g>
      </> : <>
        <g transform="translate(89 4)">
          <path d="M10 36H83L77 84Q76 91 69 91H24Q17 91 16 84Z" fill="currentColor" opacity=".58" />
          <g transform="rotate(-17 34 48)">
            <rect x="20" y="10" width="45" height="57" rx="4" fill="var(--app-panel)" stroke="currentColor" strokeOpacity=".35" />
            <path d="M29 20H45M29 27H56M29 34H56" stroke="currentColor" strokeWidth="2.5" opacity=".4" />
          </g>
          <path d="M10 36H83L77 84Q76 91 69 91H24Q17 91 16 84Z" fill={fill} />
          <path d="M31 53l2 24m13-24v24m15-24-2 24" stroke="var(--app-panel)" opacity=".65" strokeWidth="3" />
          <g transform="rotate(24 84 32)" fill="currentColor">
            <rect x="51" y="19" width="80" height="9" rx="4.5" opacity=".85" />
            <path d="M80 19v-5q0-4 4-4h14q4 0 4 4v5" stroke="currentColor" strokeWidth="4" fill="none" />
          </g>
        </g>
        <path d="M85 83C44 88 35 33 79 26m-13-8 14 8-10 13" stroke="currentColor" strokeWidth="3" opacity=".65" />
      </>}
    </svg>
  );
}
