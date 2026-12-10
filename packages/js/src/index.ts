/**
 * `@hogsend/js` — zero-dependency browser core SDK. Barrel: the
 * `createHogsend` factory, error classes, the store, and type-only re-exports.
 * Subpath entries (`./preferences`, `./feed`, `./banner`, `./realtime`) keep
 * surface-specific code out of the core import.
 */

export type {
  ClickIdParam,
  ParsedAttribution,
  StoredAttribution,
} from "./attribution/index.js";
export {
  ATTRIBUTION_STORAGE_KEY,
  buildAttributionFields,
  CLICK_ID_PARAMS,
  parseAttribution,
} from "./attribution/index.js";
export type {
  Banner,
  BannerClient,
  BannerClientOptions,
  BannerStore,
} from "./banner/index.js";
export {
  bannerCategory,
  createBannerClient,
  createBannerStore,
} from "./banner/index.js";
export { createHogsend } from "./client.js";
export type {
  ContactClient,
  ContactClientOptions,
  ContactTraits,
} from "./contact/index.js";
export { createContactClient } from "./contact/index.js";
export { HogsendAPIError, RateLimitError } from "./errors.js";
export type {
  FeedBlock,
  FeedClient,
  FeedFetchOptions,
  FeedItem,
  FeedItemStatus,
  FeedMetadata,
  FeedPageInfo,
  MarkState,
} from "./feed/index.js";
export type {
  FlagsClient,
  FlagsClientOptions,
  FlagsMap,
} from "./flags/index.js";
export { createFlagsClient } from "./flags/index.js";
export {
  CROSS_DOMAIN_PARAM,
  decorateCrossDomainUrl,
} from "./identity/cross-domain.js";
export type { CookieStorageOptions } from "./identity/storage.js";
export {
  createCookieStorage,
  createLocalStorage,
  createMemoryStorage,
} from "./identity/storage.js";
export {
  ALL_EMAILS_CATEGORY,
  PREFERENCE_CHANGED_EVENT,
} from "./preferences/index.js";
export type {
  PollFetcher,
  PollTransportOptions,
  RealtimeChannel,
  RealtimeTransport,
  SseTransportOptions,
} from "./realtime/index.js";
export {
  createPollTransport,
  createSseTransport,
} from "./realtime/index.js";
export type {
  ReferralClient,
  ReferralClientOptions,
  ReferralLink,
  ReferralLinkOptions,
  ReferralMe,
  ReferralStats,
} from "./referral/index.js";
export { createReferralClient } from "./referral/index.js";
export type { Patch, Store } from "./store/external-store.js";
export { createStore } from "./store/external-store.js";
export type {
  ShowToastInput,
  Toast,
  ToastClient,
  ToastClientOptions,
} from "./toast/index.js";
export { createToastClient } from "./toast/index.js";
export type {
  BannerSliceState,
  CaptureOptions,
  CaptureResult,
  ColorMode,
  ContactSlice,
  DataLayerConfig,
  DataLayerEntry,
  DataLayerInbound,
  DataLayerMapFn,
  DataLayerPushConfig,
  DataLayerTransformFn,
  FeedSliceState,
  Hogsend,
  HogsendConfig,
  HogsendState,
  IdentitySlice,
  ListSummary,
  PreferencesClient,
  PreferencesState,
  Properties,
  RealtimeMode,
  ReferralSliceState,
  StorageAdapter,
} from "./types.js";
