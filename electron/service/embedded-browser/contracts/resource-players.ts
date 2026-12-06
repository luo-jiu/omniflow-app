export type CapturePlayer = { id: number; label: string }
export type CapturePlayerInventory = {
  document: string
  players: CapturePlayer[]
  picked: number
  pickRevision: number
}
export type ObservedPlayer = CapturePlayer & { urls: string[] }
export type ObservedPlayers = { players: ObservedPlayer[]; picked: number; pickRevision: number }

export const PLAYER_REPORT_URL_BUDGET = 512 * 1024

export function parsePlayerInventory(value: unknown): CapturePlayerInventory | null {
  if (!value || typeof value !== 'object') return null
  const { document, players, picked, pickRevision } = value as CapturePlayerInventory
  if (typeof document !== 'string' || !/^\d+-\d+$/.test(document) || !Array.isArray(players) || players.length > 128
    || !Number.isSafeInteger(picked) || picked < 0 || !Number.isSafeInteger(pickRevision) || pickRevision < 0) return null
  const unique = new Set<number>()
  for (const player of players) {
    if (!player || !Number.isSafeInteger(player.id) || player.id <= 0 || unique.has(player.id)
      || typeof player.label !== 'string' || player.label.length > 120) return null
    unique.add(player.id)
  }
  if (picked && !unique.has(picked)) return null
  return { document, players: players.map(({ id, label }) => ({ id, label })), picked, pickRevision }
}

export function playerMediaUrl(url: string) {
  return url.split('#', 1)[0]
}
