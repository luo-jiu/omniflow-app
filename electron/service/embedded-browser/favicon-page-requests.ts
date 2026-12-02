import { randomUUID } from 'node:crypto'

// Electron exposes the fragment to webRequest, while HTTP sends only the path and query.
const requests = new Map<string, number>()

export async function withFaviconPageRequest<T>(contentsId: number, source: URL, run: (url: string) => Promise<T>) {
  const request = new URL(source)
  request.hash = randomUUID()
  requests.set(request.href, contentsId)
  try {
    return await run(request.href)
  } finally {
    requests.delete(request.href)
  }
}

export function isFaviconPageRequest(contentsId: number, url: string) {
  return requests.get(url) === contentsId
}
