import styled from 'styled-components';

// Directory menus reserve the same seven columns for types and tags.
// Other palettes keep their intrinsic width and add one track per choice.
export const MenuPaletteRow = styled.div`
  --menu-palette-slot-width: 24px;
  display: grid;
  grid-auto-flow: column;
  grid-template-columns: repeat(var(--menu-palette-slots, 1), var(--menu-palette-slot-width));
  grid-auto-columns: var(--menu-palette-slot-width);
  justify-content: start;
  padding: 3px 7px 2px 3px;
`;
