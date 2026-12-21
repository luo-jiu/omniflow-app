import { expect, it } from 'vitest';
import type { FileViewerTab } from '@/contexts/file-viewer.context';
import { needsViewerLinkRefresh } from './viewer-link-expiry';

const resource: FileViewerTab = {
  id: 'file:812', nodeId: 812, libraryId: 602, fileType: 'pdf', fileName: 'notes.pdf',
  fileUrl: 'https://bucket.example/notes?X-Amz-Signature=test&X-Amz-Date=20261215T003000Z&X-Amz-Expires=3600',
  loading: false, contentRevision: null,
};

it('renews expiring object-store links using their actual issue time', () => {
  const end = Date.UTC(2026, 11, 15, 1, 30);
  expect(needsViewerLinkRefresh(resource, end - 60_000)).toBe(false);
  expect(needsViewerLinkRefresh(resource, end - 5_000)).toBe(true);
  expect(needsViewerLinkRefresh(resource, end + 1000)).toBe(true);
  expect(needsViewerLinkRefresh({ ...resource, fileType: 'spreadsheet' }, end)).toBe(true);
  expect(needsViewerLinkRefresh({ ...resource, fileUrl: 'https://bucket.example/a?Expires=1&Signature=a&AWSAccessKeyId=x' }, end)).toBe(true);
  for (const fileUrl of ['https://site.example/file?Expires=1', 'data:text/plain;base64,e30=', 'local://file',
    'https://bucket.example/a?X-Amz-Signature=x&X-Amz-Date=oops&X-Amz-Expires=1']) {
    expect(needsViewerLinkRefresh({ ...resource, fileUrl }, end)).toBe(false);
  }
  expect(needsViewerLinkRefresh({ ...resource, fileType: 'gallery' }, end)).toBe(false);
  expect(needsViewerLinkRefresh({ ...resource, nodeId: null }, end)).toBe(false);
});
