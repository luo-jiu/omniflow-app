import { execFileSync } from 'node:child_process';
import { access, mkdir, mkdtemp, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform === 'darwin') {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const source = path.join(root, 'native/library-access-key/library_access_key.mm');
  const includes = path.resolve(path.dirname(process.execPath), '../include/node');
  await access(path.join(includes, 'node_api.h'));
  const destination = path.join(root, 'build/native/library-access-key');
  await mkdir(destination, { recursive: true });
  const scratch = await mkdtemp(path.join(destination, '.build-'));
  try {
    for (const [arch, clangArch] of [['arm64', 'arm64'], ['x64', 'x86_64']]) {
      const binary = 'library-access-key.node';
      const output = path.join(scratch, binary);
      execFileSync('/usr/bin/xcrun', ['--sdk', 'macosx', 'clang++', '-arch', clangArch, '-mmacosx-version-min=12.0',
        '-std=c++17', '-O2', '-fobjc-arc', '-bundle', '-undefined', 'dynamic_lookup', '-framework', 'Foundation',
        '-framework', 'LocalAuthentication', '-framework', 'Security', '-DNAPI_VERSION=8', '-I', includes, source, '-o', output],
      { stdio: 'inherit' });
      const directory = path.join(destination, `darwin-${arch}`);
      await mkdir(directory, { recursive: true });
      await rename(output, path.join(directory, binary));
    }
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
