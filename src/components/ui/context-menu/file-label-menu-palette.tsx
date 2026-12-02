import styled from 'styled-components';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import { FileLabelSwatch } from '@/components/ui/file-label-swatch';
import { getFileLabelPaletteEntries, type FileLabelPaletteEntry, type NativeFileLabelPaletteItem } from '@/shared/directory-menu';
import { resolveFileLabelPresetAction, type FileLabelPresetKey } from '@/shared/file-label-presets';
import { useI18n } from '@/shared/i18n/react';
import { MenuPaletteRow } from './menu-palette-row';

const QuickLabelButton = styled.button`
  ${focusVisibleStyles}
  display: grid;
  position: relative;
  place-items: center;
  height: 25px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  cursor: pointer;

  > span, > svg {
    transition: transform 100ms ease-out;
  }

  &:hover > span, &:hover > svg,
  &:focus-visible > span, &:focus-visible > svg {
    transform: scale(1.14);
  }

  @media (prefers-reduced-motion: reduce) {
    > span, > svg { transition: none; }
  }

  svg {
    position: absolute;
    inset: 0;
    margin: auto;
    color: white;
    filter: drop-shadow(0 0 1px #000);
    pointer-events: none;
  }
`;

type OrderedPaletteItem = Extract<NativeFileLabelPaletteItem, { entries: readonly FileLabelPaletteEntry[] }>;
type PresetPaletteItem = Extract<NativeFileLabelPaletteItem, { checkedPresets: readonly FileLabelPresetKey[] }>;

export type FileLabelMenuPaletteItem = (OrderedPaletteItem & {
  onSelect: (key: string) => void | Promise<void>;
}) | (PresetPaletteItem & {
  onSelect: (presetKey: FileLabelPresetKey) => void | Promise<void>;
});

export default function FileLabelMenuPalette({ item, onItemClick, onPreview }: {
  item: FileLabelMenuPaletteItem;
  onItemClick?: () => void;
  onPreview: (name: string | undefined) => void;
}) {
  const { locale, t } = useI18n();
  return (
    <MenuPaletteRow role="group" aria-label={t('tags.menu.quickColors')}>
      {getFileLabelPaletteEntries(item, locale).map(({ key, presetKey, name, color, checked }) => (
        <QuickLabelButton
          key={key}
          type="button"
          role="menuitemcheckbox"
          aria-label={name}
          aria-checked={checked}
          onMouseEnter={() => onPreview(name)}
          onMouseLeave={() => onPreview(undefined)}
          onFocus={() => onPreview(name)}
          onBlur={() => onPreview(undefined)}
          onClick={event => {
            event.stopPropagation();
            if ('entries' in item) void item.onSelect(key);
            else {
              const preset = resolveFileLabelPresetAction(key);
              if (preset) void item.onSelect(preset);
            }
            onItemClick?.();
          }}
        >
          <FileLabelSwatch color={color} presetKey={presetKey} />
          {checked && (
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
              <path d="m2 5 2 2 4-4" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </QuickLabelButton>
      ))}
    </MenuPaletteRow>
  );
}
