import path from 'node:path'
import { HlsLiveTask, type HlsLiveTaskOptions, type HlsLiveTaskStopResult } from './hls-live-task'

export type FrozenHlsCapture = HlsLiveTaskStopResult & { audio?: HlsLiveTaskStopResult }

export class HlsLiveCapture {
  private readonly video: HlsLiveTask
  private readonly audio?: HlsLiveTask
  private readonly root: string

  constructor(root: string, video: HlsLiveTaskOptions, audio?: HlsLiveTaskOptions) {
    this.root = root
    this.video = new HlsLiveTask({ ...video, workDirectoryPath: path.join(root, 'primary') })
    if (audio) this.audio = new HlsLiveTask({ ...audio, workDirectoryPath: path.join(root, 'audio') })
  }

  getCurrentWorkDirectoryPath() { return this.root }

  async start() {
    try {
      await Promise.all([this.video.start(), this.audio?.start()])
    } catch (error) {
      await this.discard()
      throw error
    }
  }

  async stop(signal: AbortSignal): Promise<FrozenHlsCapture> {
    const [video, audio] = await Promise.allSettled([this.video.stop(signal, Boolean(this.audio)), this.audio?.stop(signal, true)])
    if (video.status === 'rejected') throw video.reason
    if (audio.status === 'rejected') throw audio.reason
    return { ...video.value, totalFragments: video.value.totalFragments + (audio.value?.totalFragments || 0), workDirectoryPath: this.root, audio: audio.value }
  }

  async discard() {
    await Promise.all([this.video.discard(), this.audio?.discard()])
  }
}
