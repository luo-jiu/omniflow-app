import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, expect, it, vi } from 'vitest';
import {
  createLibraryTag, queryLibraryTags, readNodeFileLabelBadges, updateNodeTags,
  type NodeFileLabelBadgesEntry, type TagItem,
} from '@/features/tag-management/services/tag.api';
import type { FileLabelPickerResult, FileLabelPickerView } from '../components/FileLabelPickerDialog';
import { useFileLabelPicker } from './useFileLabelPicker';

vi.mock('@douyinfe/semi-ui', () => ({ Toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } }));
vi.mock('@/utils/auth', () => ({ auth: { getToken: () => 'test-token', getUsername: () => 'test-user' } }));
vi.mock('../components/FileLabelPickerDialog', () => ({ FileLabelPickerDialog: () => null }));
vi.mock('@/features/tag-management/services/tag.api', () => ({
  createLibraryTag: vi.fn(), queryLibraryTags: vi.fn(), readNodeFileLabelBadges: vi.fn(),
  readNodeTags: vi.fn(), updateNodeTags: vi.fn(),
}));

const libraryId = 42;
const label: TagItem = {
  id: 81, libraryId, name: '已看完', color: '#1F6FEB', enabled: 1, sortOrder: 8, usage: 'file_label',
};
const confirmDraft = {
  type: 'confirm',
  draft: { customName: ` ${label.name} `, customColor: label.color, desired: {}, creating: true },
} satisfies FileLabelPickerResult;

let view: ReactTestRenderer | undefined;
afterEach(() => {
  act(() => view?.unmount());
  view = undefined;
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

function renderPicker() {
  const onCreated = vi.fn();
  const onChanged = vi.fn();
  let picker!: ReturnType<typeof useFileLabelPicker>;
  function Probe({ scopeKey }: { scopeKey: string }) {
    picker = useFileLabelPicker({ libraryId, scopeKey, onCreated, onChanged });
    return null;
  }
  act(() => { view = create(<Probe scopeKey="first-scope" />); });
  return {
    picker, onCreated, onChanged,
    changeScope: () => act(() => view!.update(<Probe scopeKey="second-scope" />)),
  };
}

it('opens the dedicated create form immediately and creates a label without reading the catalog or membership', async () => {
  const open = vi.fn<(type: string, props: FileLabelPickerView, requestId: string) => Promise<FileLabelPickerResult>>()
    .mockResolvedValue(confirmDraft);
  vi.stubGlobal('window', { electronOverlay: { open } });
  vi.mocked(createLibraryTag).mockResolvedValue(label);
  const { picker, onCreated, onChanged } = renderPicker();

  await picker.openFileLabelPicker({ nodeIds: [], startCreating: true });

  expect(open).toHaveBeenCalledWith('file-label-picker', expect.objectContaining({
    createOnly: true, entries: [], presets: [], count: 0, draft: expect.objectContaining({ creating: true }),
  }), expect.any(String));
  expect(queryLibraryTags).not.toHaveBeenCalled();
  expect(readNodeFileLabelBadges).not.toHaveBeenCalled();
  expect(vi.mocked(createLibraryTag).mock.calls).toEqual([[libraryId, {
    name: label.name, color: label.color, usage: 'file_label', presetKey: undefined,
  }]]);
  expect(onCreated.mock.calls).toEqual([[label]]);
  expect(onChanged).not.toHaveBeenCalled();
});

it('adds a custom quick label only where it is missing and removes it once all targets are tagged', async () => {
  const readMembership = vi.mocked(readNodeFileLabelBadges);
  readMembership.mockResolvedValueOnce([{ nodeId: 101, tags: [label] }, { nodeId: 102, tags: [] }])
    .mockResolvedValueOnce([{ nodeId: 101, tags: [label] }, { nodeId: 102, tags: [label] }]);
  vi.mocked(updateNodeTags).mockImplementation(async (nodeId, delta) => ({
    nodeId, libraryId, parentId: 100, affectedParentIds: [100], tagIds: delta.addTagIds, dryRun: false,
  }));
  const { picker, onChanged, onCreated } = renderPicker();

  await picker.toggleQuickFileLabel({ nodeIds: [101, 102, 101], label });

  expect(readMembership).toHaveBeenCalledWith(libraryId, [101, 102]);
  expect(vi.mocked(updateNodeTags).mock.calls).toEqual([[102, { libraryId, addTagIds: [label.id], removeTagIds: [] }]]);
  expect(onChanged.mock.calls).toEqual([[[102]]]);

  await picker.toggleQuickFileLabel({ nodeIds: [101, 102], label });

  for (const [index, nodeId] of [101, 102].entries()) {
    expect(updateNodeTags).toHaveBeenNthCalledWith(index + 2, nodeId, { libraryId, addTagIds: [], removeTagIds: [label.id] });
  }
  expect(onChanged).toHaveBeenNthCalledWith(2, [101, 102]);
  expect(queryLibraryTags).not.toHaveBeenCalled();
  expect(createLibraryTag).not.toHaveBeenCalled();
  expect(onCreated).not.toHaveBeenCalled();
});

it('does not read for a mismatched library or write after the scope changes during a read', async () => {
  let resolveMembership!: (entries: NodeFileLabelBadgesEntry[]) => void;
  const readMembership = vi.mocked(readNodeFileLabelBadges)
    .mockImplementation(() => new Promise(resolve => { resolveMembership = resolve; }));
  const { picker, onChanged, changeScope } = renderPicker();
  await picker.toggleQuickFileLabel({ nodeIds: [101], label: { ...label, libraryId: 43 } });
  expect(readMembership).not.toHaveBeenCalled();

  const pending = picker.toggleQuickFileLabel({ nodeIds: [101], label });
  expect(readMembership.mock.calls).toEqual([[libraryId, [101]]]);
  changeScope();
  resolveMembership([{ nodeId: 101, tags: [] }]);
  await pending;

  expect(updateNodeTags).not.toHaveBeenCalled();
  expect(onChanged).not.toHaveBeenCalled();
});
