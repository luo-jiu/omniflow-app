import { ColorPicker } from '@douyinfe/semi-ui';
import styled from 'styled-components';
import { ThemeSurface } from '@/components/ui/theme-foundation';
import { focusVisibleStyles } from '@/components/ui/theme-foundation-styles';
import { useI18n } from '@/shared/i18n/react';

const ColorEditor = styled(ThemeSurface)`
  justify-self: end;
  padding: 10px;
  border-radius: var(--app-radius-medium);

  .semi-colorPicker-colorChooseArea {
    border-radius: var(--app-radius-small);
  }

  .semi-colorPicker-colorSlider {
    margin-block-start: 10px;
  }

  .semi-colorPicker-formatSelect {
    display: none;
  }
`;

export const ColorButton = styled.button`
  ${focusVisibleStyles}
  display: grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: var(--app-radius-medium);
  background: transparent;
  cursor: pointer;
`;

export function FileLabelColorEditor({ id, color, onChange }: {
  id: string; color: string; onChange: (hex: string) => void;
}) {
  const { t } = useI18n();
  return <ColorEditor $surface="popover" id={id} role="group" aria-label={t('tags.filePicker.customColor')}>
    <ColorPicker
      value={ColorPicker.colorStringToValue(color)}
      onChange={({ hex }) => {
        if (/^#[\da-f]{6}$/i.test(hex)) {
          onChange(hex.toUpperCase());
        }
      }}
      width={220}
      height={108}
      alpha={false}
      eyeDropper={false}
      defaultFormat="hex"
    />
  </ColorEditor>;
}
