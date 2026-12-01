const librarySeparator = '://';

function encodeLibraryName(name: string): string {
  return name.trim().replace(/[%/:]/g, character => encodeURIComponent(character));
}

export function formatLibraryPath(libraryName: string, relativePath: string): string {
  const namespace = encodeLibraryName(libraryName);
  return namespace ? `${namespace}${librarySeparator}${relativePath}` : relativePath;
}

export function parseLibraryDirectoryPath(
  input: string,
  selectedLibraryId: number,
  libraries: readonly { id: number; name: string }[],
): { libraryId: number; segments: string[] } {
  let path = input;
  let libraryId = selectedLibraryId;
  if (!path.trim()) throw new Error('请输入目标目录路径');

  const separatorIndex = path.startsWith('/') ? -1 : path.indexOf(librarySeparator);
  if (separatorIndex !== -1) {
    const namespace = path.slice(0, separatorIndex);
    path = path.slice(separatorIndex + librarySeparator.length);
    if (!namespace || !path.startsWith('/')) {
      throw new Error('带仓库名的路径格式为 仓库名:///目录');
    }
    const exact = libraries.filter(({ name }) => namespace === name || namespace === encodeLibraryName(name));
    const folded = namespace.toLowerCase();
    const matches = exact.length ? exact : libraries.filter(({ name }) =>
      folded === name.toLowerCase() || folded === encodeLibraryName(name).toLowerCase());
    if (matches.length === 0) throw new Error(`找不到仓库「${namespace}」`);
    if (matches.length > 1) throw new Error('有多个同名仓库，请从下拉列表选择');
    libraryId = matches[0].id;
  }

  const segments = path.split('/').filter(Boolean);
  if (segments.some(segment => segment === '.' || segment === '..')) {
    throw new Error('请输入从仓库根目录开始的路径');
  }
  return { libraryId, segments };
}
