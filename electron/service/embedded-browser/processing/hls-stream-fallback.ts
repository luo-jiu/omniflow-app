/** Only retry with local files when a different muxing or buffering strategy could help. */
export class HlsStagingRequired extends Error {
  constructor(reason: 'HLS_STREAM_FRAGMENT_TOO_LARGE' | 'HLS_INCOMPLETE' | 'HLS_STREAM_FFMPEG_FAILED' | 'CAPTURE_STREAM_BUDGET') {
    super(reason)
  }
}
