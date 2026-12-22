import styled from 'styled-components';
import { splitFileBaseNameAndExt } from '@/utils/fileTreeSettings';
import { isArchiveExtension } from '@/utils/preview-file-type';

// Clip the page inside the shadow so the cut corner casts its own silhouette.
const Paper = styled.span`
  position: relative;
  width: 47%;
  aspect-ratio: 3 / 4;
  container-type: inline-size;
  filter: drop-shadow(0 1px 1px rgb(0 0 0 / 18%)) drop-shadow(0 3px 4px rgb(0 0 0 / 16%));
  pointer-events: none;

  .sheet {
    position: absolute;
    inset: 0;
    border-radius: 4% / 3%;
    clip-path: polygon(0 0, 62% 0, 65% .6%, 99.2% 26.2%, 100% 28.5%, 100% 100%, 0 100%);
    background: linear-gradient(45deg, #f8f8f8, #f3f3f3 60%, #e5e5e5);
  }
  .sheet::before {
    content: '';
    position: absolute;
    inset: 0 0 auto auto;
    width: 36%;
    aspect-ratio: 1;
    border-bottom-left-radius: 14%;
    background: linear-gradient(45deg, #fff 12%, #fafafa 40%, #cacaca 51%);
    box-shadow: -1cqi 1.6cqi 4cqi rgb(0 0 0 / 22%);
  }
  .format {
    position: absolute;
    inset: auto 4% 4%;
    text-align: center;
    font-size: 19cqi;
    line-height: 1.1;
    font-weight: 500;
    color: #85878a;
  }
  .format[data-long] { font-size: 14cqi; }
  .zipper {
    position: absolute;
    top: 3%;
    left: 43%;
    width: 14%;
    height: 23%;
    background: radial-gradient(circle at 50% 75%, #f6f6f6 0 3.4cqi, transparent 4cqi), #a9abad;
    border-radius: 48% 48% 43% 43% / 23% 23% 26% 26%;
  }
  .zipper::after {
    content: '';
    position: absolute;
    top: 110%;
    left: 50%;
    width: 63%;
    height: 14%;
    border-radius: 2cqi;
    background: #b4b5b7;
    box-shadow: -8cqi 5cqi #b4b5b7, 0 10cqi #b4b5b7, -8cqi 15cqi #b4b5b7,
      0 20cqi #b4b5b7, -8cqi 25cqi #b4b5b7;
  }
`;

export function FileGridPaper(props: { name: string } | { label: string }) {
  const ext = 'name' in props ? /\.([ch]\+\+)$/i.exec(props.name)?.[1] ?? splitFileBaseNameAndExt(props.name).ext : '';
  const format = 'label' in props ? props.label : ext.length <= 6 ? ext.toUpperCase() : '';
  return <Paper data-file-paper="" aria-hidden="true">
    <span className="sheet" />
    {isArchiveExtension(ext) && <span className="zipper" />}
    {format && <span className="format" data-long={format.length > 4 || undefined}>{format}</span>}
  </Paper>;
}
