import type { SignedUploadRange } from '../../../../src/shared/upload-parts'

/** Only the trusted workspace sends part tickets. Source bytes and browser credentials stay in main. */
export type CaptureUploadBatch = {
  downloadId: string
  uploadId: string
  parts: SignedUploadRange[]
}
export type CapturePartReceipt = { partNumber: number; etag: string }

/** One signed ticket for output whose final byte count is not known yet. */
export type CaptureStreamTicket = {
  downloadId: string
  uploadId: string
  partNumber: number
  partSize: number
  presignedUrl: string
}
export type CaptureStreamReply = { etag: string; byteLength: number; last: boolean } | { stage: true }
