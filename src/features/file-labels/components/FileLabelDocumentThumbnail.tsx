import styled from 'styled-components';
import type { FileLabelDocumentPreview } from '../services/file-label-document-preview';

const PdfPage = styled.img`
  display: block;
  max-width: min(100%, calc(var(--file-label-preview-size, 60px) * 0.733333));
  max-height: calc(var(--file-label-preview-size, 60px) * 0.933333);
  height: auto;
  object-fit: contain;
  border-radius: 2px;
  pointer-events: none;
  &[data-grid] {
    max-width: 85%;
    max-height: 80%;
    box-shadow: 0 2px 5px rgb(0 0 0 / 22%);
  }
`;

const Page = styled.span`
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: 73.333%;
  height: 93.333%;
  padding: 8% 6.667%;
  overflow: hidden;
  border: 1px solid var(--app-border);
  border-radius: 3px;
  background: var(--app-bg-elevated);
  color: var(--app-text);
  text-align: start;
  font-size: calc(var(--file-label-preview-size, 60px) * 0.066667);
  line-height: 1.5;
  pointer-events: none;

  .document-line,
  .document-cell {
    flex: none;
    display: block;
    min-height: 1.5em;
    overflow: hidden;
    white-space: pre;
  }
  .document-row {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
  }
  .document-cell {
    padding-inline: .22em;
    border: .5px solid var(--app-border);
  }

  /* A print stays on white paper in both themes. Scale the type with the page. */
  &[data-grid] {
    container-type: inline-size;
    width: 48%;
    height: auto;
    aspect-ratio: 3 / 4;
    padding: 4% 3.3%;
    background: #fff;
    color: #19191b;
    border: 0;
    border-radius: 11% / 8.25%;
    box-shadow: 0 1px 2px rgb(0 0 0 / 12%), 0 3px 5px rgb(0 0 0 / 16%);

    .document-line {
      font-size: 3.8cqi;
      line-height: 1.27;
      min-height: 1em;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .document-line[data-heading] {
      font-size: 4.65cqi;
      line-height: 1.6;
      font-weight: 750;
      margin-bottom: .4em;
    }
    .document-line[data-heading='1'] { font-size: 5.6cqi; }
  }

  &[data-grid][data-file-label-document-preview='table'] {
    width: 64%;
    aspect-ratio: 4 / 3;
    border-radius: 8.25% / 11%;
    padding: 1.6% 2.4%;
    .document-cell {
      font-size: 3cqi;
      border: 0;
      box-shadow: inset -.5px -.5px #e1e1e1;
    }
    .document-row:first-child {
      background: #f2f2f2;
      font-weight: 650;
    }
  }
`;

interface Props {
  preview: FileLabelDocumentPreview;
  grid?: boolean;
  name?: string;
}

export function FileLabelDocumentThumbnail({ preview, grid, name }: Props) {
  if (preview.kind === 'pdf') {
    return <PdfPage data-file-label-document-preview="pdf" data-grid={grid || undefined} src={preview.url} alt="" aria-hidden="true" draggable={false} />;
  }
  const markdown = grid && /\.(md|markdown)$/i.test(name ?? '');
  const rows = preview.kind === 'table' ? preview.rows.slice(0, grid ? undefined : 6) : [];
  const columns = Math.max(0, ...rows.map(row => row.length));
  const width = grid ? columns : Math.min(3, columns);
  return (
    <Page aria-hidden="true" data-grid={grid || undefined} data-file-label-document-preview={preview.kind}>
      {preview.kind === 'text'
        ? preview.lines.slice(0, grid ? undefined : 6).map((line, index) => {
          const heading = markdown ? /^(#{1,6})\s+(.+)/.exec(line) : null;
          return <span className="document-line" key={index} data-heading={heading?.[1].length}>{heading?.[2] ?? line}</span>;
        })
        : rows.map((row, index) => (
          <span className="document-row" key={index}>
            {Array.from({ length: width }, (_, column) => (
              <span className="document-cell" key={column}>{row[column]}</span>
            ))}
          </span>
        ))}
    </Page>
  );
}
