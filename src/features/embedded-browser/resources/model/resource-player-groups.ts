import { playerMediaUrl, type CapturePlayerInventory } from '../../../../../electron/service/embedded-browser/contracts/resource-players'
import type { EmbeddedBrowserCapturedResource } from '../types'
import type { CapturedManifestInspection } from './embedded-browser-resource.presentation'

export function manifestMediaUrls(inspection: CapturedManifestInspection): string[] {
  const urls = new Set<string>()
  function add(url?: string) { if (url && /^https?:\/\//i.test(url)) urls.add(playerMediaUrl(url)) }
  if (inspection.type === 'hls') {
    const { variants, renditions, segments, maps, keys } = inspection.manifest
    for (const collection of [variants, renditions, segments, maps, keys]) {
      for (const item of collection) add(item.url)
    }
  } else if (inspection.type === 'mpd') {
    for (const representation of inspection.manifest.representations) {
      add(representation.initializationUrl)
      for (const segment of representation.segments) add(segment.url)
    }
  }
  return [...urls]
}

// An exact URL can be declared by multiple players, including through different manifests.
// Zero means shared. Missing evidence and shared items both appear in the public section.
export function resolveResourcePlayerGroups(resources: EmbeddedBrowserCapturedResource[], inventory: CapturePlayerInventory | undefined,
  manifestLinks: ReadonlyMap<string, readonly string[]>) {
  const owners = new Map<string, number>()
  const children = new Map<string, Set<string>>()
  const queue: string[] = []
  function claim(url: string, player: number) {
    const previous = owners.get(url)
    if (previous === 0 || previous === player) return
    owners.set(url, previous === undefined ? player : 0)
    queue.push(url)
  }
  if (!inventory?.players.length) return owners
  for (const resource of resources) {
    if (resource.playerDocument !== inventory.document) continue
    const url = playerMediaUrl(resource.url)
    if (resource.playerId !== undefined) claim(url, resource.playerId)
    const links = manifestLinks.get(resource.id)
    if (links) {
      const outgoing = children.get(url) || new Set<string>()
      for (const link of links) outgoing.add(link)
      children.set(url, outgoing)
    }
  }
  for (let index = 0; index < queue.length; index++) {
    const url = queue[index]
    const links = children.get(url)
    if (links) for (const linked of links) claim(linked, owners.get(url)!)
  }
  return owners
}
