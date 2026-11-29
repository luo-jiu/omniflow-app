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
`;

const Page = styled.span`
  display: flex;
  flex-direction: column;
  align-items: stretch;
  box-sizing: border-box;
  width: calc(var(--file-label-preview-size, 60px) * 0.733333);
  max-width: 100%;
  height: calc(var(--file-label-preview-size, 60px) * 0.933333);
  gap: 1px;
  padding: calc(var(--file-label-preview-size, 60px) * 0.083333) calc(var(--file-label-preview-size, 60px) * 0.066667);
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
    display: block;
    min-width: 0;
    min-height: 1.5em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: pre;
  }

  &[data-file-label-document-preview='table'] {
    gap: 0;
  }

  .document-row {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
  }

  .document-cell {
    padding-inline: 1px;
    border: 0.5px solid var(--app-border);
    white-space: nowrap;
  }
`;

export function FileLabelDocumentThumbnail({ preview }: { preview: FileLabelDocumentPreview }) {
  if (preview.kind === 'pdf') {
    return <PdfPage data-file-label-document-preview="pdf" src={preview.url} alt="" aria-hidden="true" draggable={false} />;
  }
  const width = preview.kind === 'table' ? Math.max(...preview.rows.map(row => row.length)) : 0;
  return (
    <Page aria-hidden="true" data-file-label-document-preview={preview.kind}>
      {preview.kind === 'text'
        ? preview.lines.map((line, index) => <span className="document-line" key={index}>{line}</span>)
        : preview.rows.map((row, index) => (
          <span className="document-row" key={index}>
            {Array.from({ length: width }, (_, column) => (
              <span className="document-cell" key={column}>{row[column]}</span>
            ))}
          </span>
        ))}
    </Page>
  );
}
