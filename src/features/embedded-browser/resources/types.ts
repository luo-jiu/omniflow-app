export {
  CapturedResourceContract,
  isCaptureFeatureEnabled,
} from '../../../../electron/service/embedded-browser/contracts/captured-resource';
export type {
  CaptureFeature,
  EmbeddedBrowserCapturedResourceMergePayload,
  ActiveResourceStateSnapshot as EmbeddedBrowserResourceCaptureSnapshot,
  CapturedResourceKind as EmbeddedBrowserCapturedResourceKind,
  CapturedResourceProjection as EmbeddedBrowserCapturedResource,
  CapturedResourceSource as EmbeddedBrowserCapturedResourceSource,
  ResourceStateChange as EmbeddedBrowserResourceStateChange,
  ResourceStateSnapshot as EmbeddedBrowserResourceStateSnapshot,
} from '../../../../electron/service/embedded-browser/contracts/captured-resource';

export type { EmbeddedBrowserCatchToolkitStatePayload as EmbeddedBrowserCatchToolkitState } from '../../../../electron/service/embeddedBrowserCatchToolkitPageBridge';
