import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { systemWorkspaceMeta } from './registry';

vi.mock('./views/overview', () => ({ default: () => null }));
vi.mock('./views/settings', () => ({ default: () => null }));
vi.mock('./views/uploads', () => ({ default: () => null }));
vi.mock('./views/recycle-bin', () => ({ default: () => null }));
vi.mock('./views/profile', () => ({ default: () => null }));
vi.mock('./views/resource-monitor', () => ({ default: () => null }));

it('uses the shared small outline for each system tab', () => {
  for (const { icon } of Object.values(systemWorkspaceMeta)) {
    const markup = renderToStaticMarkup(icon);
    expect(markup).toContain('app-outline-icon');
    expect(markup).toContain('width="16" height="16"');
    expect(markup).toContain('stroke-width="1.25"');
    expect(markup).toContain('fill="none"');
  }
  expect(renderToStaticMarkup(systemWorkspaceMeta.overview.icon)).toContain('lucide-layout-grid');
  expect(renderToStaticMarkup(systemWorkspaceMeta['resource-monitor'].icon)).toContain('lucide-activity');
});
