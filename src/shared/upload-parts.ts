/** All offsets refer to the original file. Part numbers are one-based. */
export type SignedUploadRange = {
  partNumber: number;
  presignedUrl: string;
  byteOffset: number;
  byteLength: number;
};

export type PresignedFilePart = SignedUploadRange & {
  uploadId: string;
  filePath: string;
  contentType?: string;
};

export type PresignedFileReceipt = {
  status: number;
  etag: string;
  body: string;
  sourceSize: number;
  sourceVersion: string;
};
