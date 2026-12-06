// Contact identity resolution, merge folds, alias management, serialization,
// and CRUD live in cohesive modules under `./contacts/`. This barrel preserves
// the exact import surface for every internal caller, test mock, and public
// re-export (PRD 13).

export {
  collidesWithIdentified,
  deleteIdentityAliasesForContact,
  resolveViaAlias,
} from "./contacts/aliases.js";
export {
  findContacts,
  lookupContactIdByKey,
  resolveContact,
  resolveRecipient,
  softDeleteContact,
  upsertContact,
} from "./contacts/crud.js";
export {
  resolveContactNoCreate,
  resolveOrCreateContact,
} from "./contacts/resolver.js";
export {
  contactKey,
  contactKeySql,
  contactSearchFilter,
  identifiedContactFilter,
  normalizeEmail,
  normalizeEmailOrNull,
  projectPublicContact,
  type SerializedContact,
  serializeContact,
  serializePrefs,
} from "./contacts/serialization.js";
export { CONTACT_HISTORY_TABLES } from "./contacts/subject-tables.js";
export {
  ALIAS_REASON_BACKFILL,
  ALIAS_REASON_RESOLVE,
  ALL_IDENTITY_KINDS,
  ContactProvenanceLostError,
  type IdentityKind,
  type Kind,
  type MergedLinkUnlink,
  PublishableAnonymousMergeError,
  type ResolvePolicy,
  UntrustedKeyKindError,
  UUID_REGEX,
} from "./contacts/types.js";
