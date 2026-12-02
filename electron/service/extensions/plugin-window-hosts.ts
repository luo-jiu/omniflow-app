import type { BrowserWindow } from 'electron'

/** Native plugin instances stay with their original window throughout their lifetime. */
export class PluginWindowHosts<T extends { dispose(): void }> {
  private readonly hosts = new Map<BrowserWindow, { value: T; release(): void }>()

  constructor(private readonly create: (parent: BrowserWindow) => T) {}

  get(parent: BrowserWindow) {
    const existing = this.hosts.get(parent)
    if (existing) return existing.value
    const value = this.create(parent)
    const release = () => {
      parent.off('closed', release)
      this.hosts.delete(parent)
      value.dispose()
    }
    parent.once('closed', release)
    this.hosts.set(parent, { value, release })
    return value
  }

  dispose() {
    for (const host of this.hosts.values()) host.release()
  }
}
