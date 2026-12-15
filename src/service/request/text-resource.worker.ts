import { decodeTextResource } from './text-resource-codec';

self.onmessage = async ({ data }: MessageEvent<{ body: string; hash: boolean }>) => {
  try {
    self.postMessage(await decodeTextResource(data.body, data.hash));
  } catch {
    self.postMessage(null);
  }
};
