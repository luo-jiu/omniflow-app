export const REQUEST_UPLOAD_PROVIDER_CHECK = 'overlay:host:check-upload-provider';
export const DISPATCH_UPLOAD_PROVIDER_CHECK = 'overlay:check-upload-provider';
export const REPLY_UPLOAD_PROVIDER_CHECK = 'overlay:upload-provider-checked';

export const UPLOAD_PROVIDER_CHECK_FAILED = '无法确认存储桶是否可用，请稍后重试';

export type UploadProviderCheckResult =
  | { available: true }
  | { available: false; message: string };

export type UploadProviderCheckRequest = {
  requestId: string;
  storageProvider: string;
};

export type UploadProviderCheckAttempt = UploadProviderCheckRequest & {
  attemptId: string;
};

export type UploadProviderCheckReply = Pick<UploadProviderCheckAttempt, 'requestId' | 'attemptId'> & {
  result: UploadProviderCheckResult;
};
