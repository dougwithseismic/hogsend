import type { EmailProvider } from "@hogsend/core";
import type { Database } from "@hogsend/db";
import { emailSends } from "@hogsend/db";
import type {
  EmailSuppressionError,
  RetryOptions,
  TemplateName,
  TemplateRegistry,
} from "@hogsend/email";
import { generateUnsubscribeUrl } from "@hogsend/email";
import { eq } from "drizzle-orm";
import {
  deriveJourneyKey,
  getJourneyBoundary,
  parseJourneySendSite,
  registerKey,
} from "../journeys/journey-boundary.js";
import { logTransition } from "../journeys/journey-log.js";
import { getListRegistry } from "../lists/registry-singleton.js";
import {
  assertAttachmentsSendable,
  attachmentSendMetadata,
} from "./attachments.js";
import { lookupContactIdByKey, UUID_REGEX } from "./contacts.js";
import type { TestModeState } from "./domain-status.js";
import {
  type FrequencyCapConfig,
  type SendTrackedEmailOptions,
  type TrackedSendResult,
  trackedSendResult,
} from "./email-service-types.js";
import { isFrequencyCapped } from "./frequency-cap.js";
import { hatchet } from "./hatchet.js";
import { isGlobalControl } from "./holdout.js";
import { checkJourneySuppress } from "./journey-suppress.js";
import { createLogger, type Logger } from "./logger.js";
import { emitOutbound } from "./outbound.js";
import { readRecipientPreferences } from "./preferences.js";
import { resolveEmailTemplate } from "./studio-templates.js";
import {
  buildRedirect,
  isUnaddressable,
  logRedirect,
  NO_REDIRECT_MESSAGE,
} from "./test-mode.js";

// Module-level fallback logger for the outbound emit — the tracked-mailer's
// `logger` dep is optional, but `emitOutbound` requires one. Mirrors the
// `createLogger(process.env.LOG_LEVEL)` singleton pattern used elsewhere in the
// engine libs (define-journey, preferences).
const emitLogger = createLogger(process.env.LOG_LEVEL);

export type PrepareTrackedHtmlFn = (opts: {
  html: string;
  emailSendId: string;
  baseUrl: string;
  db: Database;
}) => Promise<string>;

/** The neutral transport header a send's idempotency key travels on. */
const IDEMPOTENCY_HEADER = "Idempotency-Key";

/**
 * Does the ACTIVE provider's TRANSPORT consume the `Idempotency-Key` header —
 * lifting it off the message before anything reaches a recipient?
 *
 * THE RULE: a provider gets the engine's replay-stable key if and only if it
 * DECLARES `capabilities.consumesIdempotencyKey: true`. Nothing else qualifies
 * it — not its id, not its package. A third party opts in the same way the
 * first-party relay does, by writing the declaration.
 *
 * Absence is NOT consent, and the default is the whole safety story. Resend and
 * Postmark forward `SendEmailOptions.headers` VERBATIM onto the delivered
 * message (Resend `headers`, Postmark `Headers`), so volunteering the key to a
 * provider that never asked would stamp internal keys — which embed Hatchet run
 * ids and wait labels (`journeySend:<runId>:<site>:<template>`) and, for
 * campaign sends, the recipient's own address (`campaign:<id>:<email>`) — onto
 * real customer mail, silently, on nothing more than an engine upgrade. So an
 * absent or `false` flag means the delivered headers are byte-for-byte what
 * they were before any of this existed.
 *
 * An `Idempotency-Key` the CALLER placed in `options.headers` themselves is
 * untouched by this gate: explicit headers pass through regardless of what the
 * provider declares, exactly as they did before the key threading existed.
 */
export function providerConsumesIdempotencyKey(
  provider: EmailProvider,
): boolean {
  return provider.capabilities?.consumesIdempotencyKey === true;
}

/**
 * Thread the send's replay-stable idempotency key onto the provider wire.
 *
 * `SendEmailOptions` has no `idempotencyKey` field — the contract is
 * deliberately provider-NEUTRAL, so the key rides as a header, and ONLY to a
 * provider that consumes it ({@link providerConsumesIdempotencyKey}): a
 * header-forwarding provider (Resend, Postmark) would deliver it to the
 * recipient as an SMTP header, so the caller passes `undefined` for those.
 *
 * This is load-bearing rather than a nicety. A transport that has to invent its
 * own key can only hash the message bytes, and that CANNOT protect a crash
 * replay: `prepareTrackedHtml` mints fresh `tracked_links` ids and an open pixel
 * carrying the send id on every attempt, so a re-drive of the SAME logical send
 * produces different HTML, a different hash, and no replay protection at all. A
 * journey replayed after a worker crash would send twice. The engine already
 * holds the only key that survives a replay (`journeySend:<runId>:<site>:<template>`,
 * the same one the `email_sends` unique index dedups on), so it hands it over —
 * one key, both dedup layers.
 *
 * An `Idempotency-Key` the CALLER already set is never clobbered: an explicit
 * header is a deliberate override, and silently replacing it would make two
 * distinct sends look like one to the transport.
 */
export function withIdempotencyHeader(
  headers: Record<string, string> | undefined,
  key: string | undefined,
): Record<string, string> | undefined {
  if (!key) return headers;
  const lower = IDEMPOTENCY_HEADER.toLowerCase();
  const already = Object.keys(headers ?? {}).some(
    (name) => name.toLowerCase() === lower,
  );
  if (already) return headers;
  return { ...(headers ?? {}), [IDEMPOTENCY_HEADER]: key };
}

interface TrackedEmailDeps {
  db: Database;
  provider: EmailProvider;
  /** The client app's template registry, threaded into {@link getTemplate}. */
  registry: TemplateRegistry;
  retryOptions?: RetryOptions;
  prepareTrackedHtml?: PrepareTrackedHtmlFn;
  /** Optional per-client frequency cap; undefined disables capping. */
  frequencyCap?: FrequencyCapConfig;
  /** Optional structured logger for operational events (e.g. cap skips). */
  logger?: Logger;
  /**
   * The active test-mode state, resolved ONCE by the mailer (cache-only) and
   * threaded in so this module stays domainStatus-unaware. `null` ⇒ live send.
   * When active, suppression/frequency/unsubscribe still key to the ORIGINAL
   * recipient (`options.to`); only the wire + `email_sends` row are redirected.
   */
  testMode?: TestModeState | null;
}

/**
 * Boundary-aware entry point. When a send reaches the tracked mailer from INSIDE
 * a journey `run()` WITHOUT an idempotency key already set — i.e. a journey that
 * called the raw `getEmailService().send(...)` instead of the `sendEmail()`
 * helper (which derives its own key) — derive the same deterministic, replay-
 * stable key HERE so the engine's exactly-once guarantee covers that path too.
 * This closes the raw-service footgun: ANY journey send is auto-keyed + memoized
 * regardless of which import the author reached for. Outside a journey, or when
 * a key is already set (sendEmail / POST /v1/emails), this is a transparent
 * pass-through to {@link sendTrackedEmailInner}.
 */
export async function sendTrackedEmail<K extends TemplateName>(
  opts: TrackedEmailDeps & { options: SendTrackedEmailOptions<K> },
): Promise<TrackedSendResult> {
  const boundary = getJourneyBoundary();
  if (!boundary || opts.options.idempotencyKey) {
    return sendTrackedEmailInner(opts);
  }

  // Raw-service send inside a journey: derive the key the same way sendEmail
  // would (site = nearest authored wait label ?? templateKey; discriminant =
  // templateKey), register it for the loud intra-run collision throw, thread it
  // onto the options, and memoize the whole send (Layer 1 fast path when the
  // engine supports eviction; Layer 2 DB key otherwise).
  const site = boundary.currentLabel ?? String(opts.options.templateKey);
  const key = deriveJourneyKey({
    kind: "send",
    anchor: boundary.runAnchor,
    site,
    discriminant: String(opts.options.templateKey),
  });
  registerKey(boundary, key);
  const keyed = {
    ...opts,
    options: { ...opts.options, idempotencyKey: key },
  };
  return boundary.memoize([key], () => sendTrackedEmailInner(keyed));
}

async function sendTrackedEmailInner<K extends TemplateName>(
  opts: TrackedEmailDeps & { options: SendTrackedEmailOptions<K> },
): Promise<TrackedSendResult> {
  const {
    db,
    provider,
    registry,
    prepareTrackedHtml,
    frequencyCap,
    logger,
    testMode,
    options,
  } = opts;

  // Attachment gate (PRD 17) — BEFORE any other work: no row is written, no
  // template rendered, no provider reached for a send whose files are invalid
  // or whose provider cannot carry them. Validation here is deliberate defence
  // in depth with the relay (a Resend/Postmark send never passes through the
  // relay, so this is the only pre-wire gate on those paths); the capability
  // check fails LOUDLY rather than quietly sending the message without its
  // files — see assertAttachmentsSendable for why absence of the flag is not
  // consent.
  if (options.attachments?.length) {
    assertAttachmentsSendable(provider, options.attachments);
  }

  // Test-mode redirect (resolved by the mailer; null ⇒ live). When active, the
  // wire `to`/`from`/`subject` + the email_sends row are redirected, but EVERY
  // preference statement below (suppression, frequency cap, unsubscribe token)
  // still keys to the ORIGINAL recipient `options.to` — preferences belong to
  // the real user, never the shared test inbox. Resolved lazily after the
  // suppression/frequency-cap branch so the original recipient's preferences are
  // honored first.
  const redirectActive = Boolean(testMode?.active);

  // The idempotency-collision result, built identically whether the prior row is
  // found by the up-front short-circuit select OR the concurrent-insert loser
  // path below: surface the winner's send id, mapping "sent" → sent and anything
  // else → a skipped/"frequency_capped" placeholder.
  const idempotentResult = (prior: {
    id: string;
    status: string;
  }): TrackedSendResult =>
    trackedSendResult({
      emailSendId: prior.id,
      messageId: "",
      status: prior.status === "sent" ? "sent" : "skipped",
      ...(prior.status === "sent" ? {} : { reason: "frequency_capped" }),
    } as Omit<TrackedSendResult, "resendId">);

  // Idempotency short-circuit (POST /v1/emails): a retry with the same key
  // returns the prior send instead of dispatching a duplicate provider call /
  // tracking artifacts (mirrors the user_events idempotency pattern).
  //
  // CRASH-SAFETY: only a TERMINAL-success ("sent") prior row is a satisfied
  // duplicate. A "queued" row means a prior attempt inserted the row but the
  // worker died before the provider returned or before the status flip — the
  // email may NEVER have gone out. Returning it as a duplicate would silently
  // suppress a never-delivered send. Instead, REUSE that row and re-drive the
  // provider call (no second row — the unique index is honored). The failed path
  // already NULLs the key, so a "failed" row never collides here.
  let reuseRowId: string | undefined;
  if (options.idempotencyKey) {
    const existing = await db
      .select({ id: emailSends.id, status: emailSends.status })
      .from(emailSends)
      .where(eq(emailSends.idempotencyKey, options.idempotencyKey))
      .limit(1);
    const prior = existing[0];
    if (prior) {
      if (prior.status === "queued") {
        reuseRowId = prior.id;
      } else {
        return idempotentResult(prior);
      }
    }
  }

  // PRD 04 dual-write — resolved ONCE here and reused by all three
  // `email_sends` insert sites below (suppressed, test-mode-blocked, real).
  //
  // D7 — keyed on `options.userId` ONLY, never on `options.to`. A raw send
  // (public /v1/emails, password reset, any journeyless dispatch) carries no
  // userId, so its row stamps NULL. Resolving by recipient ADDRESS instead
  // would make that send visible to per-contact queries that cannot see it
  // today — a read-shape change smuggled in through a write.
  //
  // D6 — wrapped: a bookkeeping resolve may never fail the send it rides on.
  // Placed AFTER the idempotency short-circuit so a deduped retry pays nothing.
  //
  // PRD 09 part B — a caller that already holds the recipient's contact id
  // (the campaign resolvers join `contacts`) passes it and skips the resolve.
  // A value that is not a uuid (an external id passed by mistake) would fail
  // the `email_sends` insert, so it falls back to the resolve instead (D6).
  let sendContactId: string | null =
    options.contactId && UUID_REGEX.test(options.contactId)
      ? options.contactId
      : null;
  if (sendContactId === null && options.userId) {
    try {
      sendContactId = await lookupContactIdByKey(db, options.userId);
    } catch (err) {
      (logger ?? emitLogger).warn(
        "email_sends contact_id dual-write resolve failed",
        {
          userId: options.userId,
          templateKey: String(options.templateKey),
          error: err instanceof Error ? err.message : String(err),
        },
      );
    }
  }

  // Resolve the template ONCE up front so its default category is available to
  // the suppression check (a public /v1/emails send may omit `category`, in
  // which case the per-category suppression must still consult the template's
  // own category — otherwise an unsubscribed recipient leaks the mail while the
  // row is stamped with that very category — risk 6 / §2.6).
  const resolvedTemplate = await resolveEmailTemplate({
    db,
    key: options.templateKey,
    props: options.props,
    registry,
  });
  const defaultSubject = resolvedTemplate.subject;
  const templateCategory = resolvedTemplate.category;

  const effectiveCategory = options.category ?? templateCategory;
  const subject = options.subject ?? defaultSubject;

  if (!options.skipPreferenceCheck) {
    const suppression = await checkSuppression(db, {
      email: options.to,
      contactId: sendContactId,
      category: effectiveCategory,
    });
    if (suppression) {
      const rows = await db
        .insert(emailSends)
        .values({
          templateKey: options.templateKey,
          fromEmail: options.from,
          toEmail: options.to,
          subject: options.subject ?? "",
          category: effectiveCategory,
          journeyStateId: options.journeyStateId,
          campaignId: options.campaignId,
          userId: options.userId,
          userEmail: options.userEmail ?? options.to,
          contactId: sendContactId,
          // First-class "suppressed" status: a provider dispatch failure
          // releases its idempotency key (catch block below), making it
          // byte-identical to this row EXCEPT for the status — so campaign
          // stats can only tell "gated by policy" from "failed at dispatch"
          // if suppression names itself here.
          status: "suppressed",
          // A suppressed send does NOT consume the idempotency key — leaving it
          // unset lets a later retry (e.g. after the recipient re-subscribes)
          // actually attempt the send rather than dedup to the suppressed row.
        })
        .returning({ id: emailSends.id });

      const suppressedRow = rows[0];
      if (!suppressedRow) throw new Error("Failed to insert email_sends row");

      return trackedSendResult({
        emailSendId: suppressedRow.id,
        messageId: "",
        status:
          suppression === "unsubscribed" ||
          suppression === "category_unsubscribed"
            ? "unsubscribed"
            : "suppressed",
      });
    }

    // Global control group (impact plan §4.3) — a deterministic contact-level
    // bucket excluded from every non-transactional send so program-level lift
    // is measurable. Runs INSIDE the non-system branch and additionally
    // exempts the transactional category (control contacts still get
    // receipts/resets). No provider call, no row — mirrors the frequency-cap
    // skip. The outbound marker is per-endpoint deduped on the contact key,
    // so the first suppressed send publishes membership exactly once.
    if (effectiveCategory !== "transactional") {
      const controlKey = options.userId ?? options.to;
      if (isGlobalControl(controlKey)) {
        logger?.info("send skipped: control_group", { to: options.to });
        void emitOutbound({
          db,
          hatchet,
          logger: logger ?? emitLogger,
          event: "contact.control_group",
          dedupeKey: `contact.control_group:${controlKey.toLowerCase()}`,
          payload: {
            userId: options.userId ?? null,
            email: options.to,
            at: new Date().toISOString(),
          },
        }).catch((err: unknown) => {
          (logger ?? emitLogger).warn("control_group marker emit failed", {
            error: err instanceof Error ? err.message : String(err),
          });
        });
        return trackedSendResult({
          emailSendId: "",
          messageId: "",
          status: "skipped",
          reason: "control_group",
        });
      }
    }

    // Frequency cap — consulted only for non-system sends (system mail sets
    // skipPreferenceCheck and bypasses both suppression and the cap). On a cap
    // hit: no provider call, no row inserted, no throw — the journey continues.
    // Keyed on the caller-supplied `options.category` (NOT the template default)
    // so the cap's byCategory/exempt rules apply exactly to what the caller
    // asked to cap — distinct from suppression, which needs the template default
    // to honor a per-category unsubscribe even when the caller omits `category`.
    if (frequencyCap) {
      const capped = await isFrequencyCapped({
        db,
        to: options.to,
        category: options.category,
        config: frequencyCap,
      });
      if (capped) {
        logger?.info("send skipped: frequency_capped", {
          to: options.to,
          category: options.category,
        });
        return trackedSendResult({
          emailSendId: "",
          messageId: "",
          status: "skipped",
          reason: "frequency_capped",
        });
      }
    }

    // Journey suppress (`meta.suppress`) — a per-recipient min-gap flooding
    // guard, enforced ONLY for journey-bound sends (a JourneyBoundary is
    // present) whose journey sets suppress > 0. Slotted ADJACENT to the
    // frequency cap so the skip mirrors it exactly: on a hit there is no
    // provider call, no `email_sends` row, and no throw — the journey run
    // continues. It MUST run AFTER the idempotency short-circuit above: a replay
    // of an already-dispatched send has to return that dup (from its prior
    // `sent` row) BEFORE any suppress evaluation, or the second drive would
    // wrongly re-evaluate suppression for a send that already went out. The
    // verdict itself is RECORDED set-once (see checkJourneySuppress) so it is
    // replay-stable. Non-journey sends (no boundary: transactional API /
    // password-reset flows) are inert here.
    const boundary = getJourneyBoundary();
    const suppress = await checkJourneySuppress({
      db,
      boundary,
      to: options.to,
      idempotencyKey: options.idempotencyKey,
    });
    if (suppress.suppressed) {
      logger?.info("send skipped: journey_suppressed", {
        to: options.to,
        journeyId: boundary?.journeyId,
      });
      return trackedSendResult({
        emailSendId: "",
        messageId: "",
        status: "skipped",
        reason: "journey_suppressed",
      });
    }
  }

  // Unsubscribe surface (RFC 8058 / CAN-SPAM): generate the per-recipient
  // unsubscribe URL ONCE and inject it both as the in-body template prop AND the
  // List-Unsubscribe / List-Unsubscribe-Post: One-Click headers, so EVERY send
  // through the tracked mailer — journey AND public /v1/emails — carries it
  // uniformly. Suppressed only for true system mail (skipPreferenceCheck). Built
  // from the SAME user_id fallback (externalId ?? contactId) the email_sends row
  // uses, keeping the token externalId consistent with the preference-center key.
  const secret = process.env.BETTER_AUTH_SECRET;
  let unsubscribeUrl: string | undefined;
  if (!options.skipPreferenceCheck && options.baseUrl && secret) {
    unsubscribeUrl = generateUnsubscribeUrl({
      baseUrl: options.baseUrl,
      secret,
      externalId: options.userId ?? options.to,
      email: options.to,
      category: effectiveCategory,
    });
  }

  // The wire header travels ONLY to a transport that consumes it (the DB-layer
  // dedup on `email_sends.idempotencyKey` below is unconditional either way) —
  // a header-forwarding provider would deliver the key to the recipient.
  const sendHeaders: Record<string, string> = {
    ...(withIdempotencyHeader(
      options.headers,
      providerConsumesIdempotencyKey(provider)
        ? options.idempotencyKey
        : undefined,
    ) ?? {}),
  };
  if (unsubscribeUrl && !("List-Unsubscribe" in sendHeaders)) {
    sendHeaders["List-Unsubscribe"] = `<${unsubscribeUrl}>`;
    sendHeaders["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }

  // Re-render the template element with the unsubscribe URL merged into props so
  // the in-body footer link renders for journeyless public sends too. Journey
  // sends already pass `unsubscribeUrl` in props (lib/email.ts); only set it when
  // the caller didn't, so we never clobber an explicitly-passed value.
  const propsRecord = options.props as unknown as
    | Record<string, unknown>
    | undefined;
  const sendTemplate =
    unsubscribeUrl && propsRecord?.unsubscribeUrl == null
      ? await resolveEmailTemplate({
          db,
          key: options.templateKey,
          props: {
            ...(propsRecord ?? {}),
            unsubscribeUrl,
          },
          registry,
        })
      : resolvedTemplate;

  // Test-mode redirect — resolved AFTER the original-recipient preference checks
  // above (suppression/frequency/unsubscribe), so preferences belong to the real
  // user. Hard-fail branch: active but unaddressable ⇒ write a `failed` row with
  // the metadata marker (so Studio surfaces the blocked send) and return a
  // skipped result. The provider is NEVER reached — the real recipient must not
  // receive mail from an unverified domain just because no test inbox is set.
  if (redirectActive && testMode && isUnaddressable(testMode)) {
    (logger ?? emitLogger).error(NO_REDIRECT_MESSAGE, {
      originalTo: options.to,
      templateKey: options.templateKey,
    });
    const rows = await db
      .insert(emailSends)
      .values({
        templateKey: options.templateKey,
        fromEmail: options.from,
        toEmail: options.to,
        subject: options.subject ?? "",
        category: effectiveCategory,
        journeyStateId: options.journeyStateId,
        campaignId: options.campaignId,
        userId: options.userId,
        userEmail: options.userEmail ?? options.to,
        contactId: sendContactId,
        // Policy-gated like suppression (the provider is never reached), so it
        // shares the "suppressed" status; metadata.testMode marks the cause.
        status: "suppressed",
        metadata: { testMode: true, originalTo: options.to },
      })
      .returning({ id: emailSends.id });
    const blockedRow = rows[0];
    if (!blockedRow) throw new Error("Failed to insert email_sends row");
    return trackedSendResult({
      emailSendId: blockedRow.id,
      messageId: "",
      status: "skipped",
      reason: "test_mode_blocked",
    });
  }

  // Active + addressable: compute the redirected wire fields ONCE. `email_sends`
  // records what ACTUALLY went out the wire (redirect inbox, prefixed subject,
  // effective from) plus the `metadata.originalTo` marker, while preferences
  // above stayed keyed to `options.to`.
  const redirect =
    redirectActive && testMode
      ? buildRedirect({
          from: options.from,
          to: options.to,
          subject,
          state: testMode,
        })
      : null;
  if (redirect && testMode) {
    logRedirect(logger ?? emitLogger, {
      originalTo: redirect.originalTo,
      redirectTo: testMode.redirectTo,
      reason: testMode.reason,
    });
  }
  const wireTo = redirect ? redirect.to : options.to;
  const wireSubject = redirect ? redirect.subject : subject;
  const wireFrom = redirect ? redirect.from : options.from;

  // `email_sends` records that the message HAD attachments — filenames, raw
  // sizes, content types — NEVER the content bytes (attachmentSendMetadata).
  // Rides the existing jsonb `metadata` column alongside the test-mode marker;
  // no schema change.
  const rowMetadata: Record<string, unknown> = {
    ...(redirect ? { testMode: true, originalTo: options.to } : {}),
    ...(options.attachments?.length
      ? { attachments: attachmentSendMetadata(options.attachments) }
      : {}),
  };

  // Re-driving an orphaned "queued" row (crash before the provider returned):
  // reuse that row instead of inserting a second one, so the provider call is
  // re-attempted while the unique idempotency key stays honored.
  let emailSendId: string;
  if (reuseRowId) {
    emailSendId = reuseRowId;
  } else {
    const baseInsert = db.insert(emailSends).values({
      templateKey: options.templateKey,
      fromEmail: wireFrom,
      toEmail: redirect ? redirect.redirectTo : options.to,
      subject: wireSubject,
      category: effectiveCategory,
      journeyStateId: options.journeyStateId,
      campaignId: options.campaignId,
      userId: options.userId,
      userEmail: options.userEmail ?? options.to,
      contactId: sendContactId,
      status: "queued",
      idempotencyKey: options.idempotencyKey,
      ...(Object.keys(rowMetadata).length > 0 ? { metadata: rowMetadata } : {}),
    });

    // With an idempotency key, swallow a concurrent-insert collision on the
    // unique index (the select-then-insert above is not atomic) and return the
    // winner.
    const insertRows = options.idempotencyKey
      ? await baseInsert
          .onConflictDoNothing({ target: emailSends.idempotencyKey })
          .returning({ id: emailSends.id })
      : await baseInsert.returning({ id: emailSends.id });

    const insertedRow = insertRows[0];
    if (!insertedRow && options.idempotencyKey) {
      // A concurrent send claimed the key first — return its row, UNLESS it is
      // an orphaned "queued" row (crash mid-send), in which case re-drive it.
      const winner = await db
        .select({ id: emailSends.id, status: emailSends.status })
        .from(emailSends)
        .where(eq(emailSends.idempotencyKey, options.idempotencyKey))
        .limit(1);
      const won = winner[0];
      if (won) {
        if (won.status !== "queued") {
          return idempotentResult(won);
        }
        emailSendId = won.id;
      } else {
        throw new Error("Failed to insert email_sends row");
      }
    } else if (!insertedRow) {
      throw new Error("Failed to insert email_sends row");
    } else {
      emailSendId = insertedRow.id;
    }
  }

  try {
    // HTML-ONLY wire — the engine ALWAYS renders React → HTML itself. When
    // tracking is on (baseUrl + prepareTrackedHtml) we render then rewrite
    // links/inject the open pixel; otherwise we render plain HTML. React Email
    // stays first-class for authoring/Studio; it never crosses the wire.
    const rawHtml = await sendTemplate.renderHtml();
    const html =
      options.baseUrl && prepareTrackedHtml
        ? await prepareTrackedHtml({
            html: rawHtml,
            emailSendId,
            baseUrl: options.baseUrl,
            db,
          })
        : rawHtml;

    // Tracking FIRST, attachments alongside (PRD 17 locked order): the html
    // above is the TRACKED html — links rewritten, open pixel injected — and
    // the attachments ride next to it on the same wire call. An attachment
    // never causes tracking to be skipped. Conditionally spread so a send with
    // no attachments hands the provider options with NO `attachments` key at
    // all — byte-identical to today's wire.
    const result = await provider.send({
      from: wireFrom,
      to: wireTo,
      subject: wireSubject,
      html,
      tags: options.tags,
      headers: sendHeaders,
      replyTo: options.replyTo,
      ...(options.attachments?.length
        ? { attachments: options.attachments }
        : {}),
    });

    const sentAt = new Date();
    await db
      .update(emailSends)
      .set({
        messageId: result.id,
        status: "sent",
        sentAt,
        updatedAt: sentAt,
      })
      .where(eq(emailSends.id, emailSendId));

    // Fire-and-forget SEND transition log — journey sends only (journeyStateId
    // present). `to` MUST be `send:<site>` where <site> is the EXACT discriminant
    // the mailer embedded in the idempotency key
    // (`journeySend:<anchor>:<site>:<templateKey>`), parsed back out so it equals
    // the id `buildJourneyGraph` emits for this send node (A2) — this joins the
    // log row to the graph node in Phase 3. Recomputing `currentLabel ?? template`
    // would MISS an explicit `idempotencyLabel`, so we reuse the embedded value;
    // fall back to that only when there is no journey `journeySend:` key. Mirrors
    // the fire-and-forget `emitOutbound` call below; never throws into the send.
    if (options.journeyStateId) {
      const boundary = getJourneyBoundary();
      const site =
        (boundary
          ? parseJourneySendSite({
              key: options.idempotencyKey,
              anchor: boundary.runAnchor,
              discriminant: String(options.templateKey),
            })
          : undefined) ??
        boundary?.currentLabel ??
        String(options.templateKey);
      logTransition({
        db,
        journeyStateId: options.journeyStateId,
        to: `send:${site}`,
        action: "send",
        detail: { template: options.templateKey, emailSendId },
      });
    }

    // OUTBOUND `email.sent` — fired ONLY on a real provider-accepted send (this
    // success branch). Suppressed/frequency-capped/failed branches and the
    // `db === undefined` mailer fallback do NOT reach here, so they never emit.
    // `dedupeKey` = `email.sent:<emailSendId>`: this runs inside the tracked
    // mailer which a journey (a Hatchet-retryable durable task) invokes, so a
    // re-execution recomputes the identical key and the unique
    // `(endpointId, dedupeKey)` index absorbs the duplicate. STRICTLY
    // fire-and-forget: an un-caught reject here would bubble into the catch below
    // and wrongly re-mark the (already sent) row `failed` (risk 2).
    void emitOutbound({
      db,
      hatchet,
      logger: logger ?? emitLogger,
      event: "email.sent",
      dedupeKey: `email.sent:${emailSendId}`,
      payload: {
        emailSendId,
        messageId: result.id,
        templateKey: options.templateKey,
        to: options.to,
        userId: options.userId ?? null,
        category: effectiveCategory ?? null,
        journeyStateId: options.journeyStateId ?? null,
        subject,
        sentAt: sentAt.toISOString(),
      },
    }).catch((err: unknown) => {
      (logger ?? emitLogger).warn("emitOutbound email.sent failed", {
        emailSendId,
        error: err instanceof Error ? err.message : String(err),
      });
    });

    return trackedSendResult({
      emailSendId,
      messageId: result.id,
      status: "sent",
    });
  } catch (error) {
    // A provider send failed (transient SMTP/network/429). Stamp `failed` AND
    // RELEASE the idempotency key (set it null), exactly like the suppression
    // path deliberately never consumes it: this lets a retry genuinely
    // RE-ATTEMPT the send rather than dedup to this failed row. Without the
    // release, the up-front short-circuit would return this `failed` row mapped
    // to `skipped`, so a real delivery failure would (a) never be re-sent and
    // (b) silently vanish from the campaign's failedCount into skippedCount.
    await db
      .update(emailSends)
      .set({
        status: "failed",
        idempotencyKey: null,
        updatedAt: new Date(),
      })
      .where(eq(emailSends.id, emailSendId));

    throw error;
  }
}

type SuppressionReason = EmailSuppressionError["reason"] | null;

async function checkSuppression(
  db: Database,
  opts: {
    email: string;
    /**
     * The send's resolved contact (the dual-write stamp already in hand at the
     * call site). PRD 05 T6: an opt-out recorded under an earlier address or
     * an earlier canonical key is reachable ONLY through the contact scope —
     * the address leg alone would mail an unsubscribed person who changed
     * email. Null for a journeyless/raw send (address leg only, unchanged).
     */
    contactId: string | null;
    category?: string;
  },
): Promise<SuppressionReason> {
  const { email, contactId, category } = opts;
  // Aggregated across ALL `email_preferences` rows for this address by the shared
  // reader — an address can legitimately have MORE THAN ONE row (multi-row
  // (user_id, email) aggregation rationale lives in readRecipientPreferences).
  const prefs = await readRecipientPreferences(db, { email, contactId });

  if (prefs.suppressed) return "suppressed";
  if (prefs.unsubscribedAll) return "unsubscribed";

  // Registry-aware polarity (§2.6, D3) — applied through the SINGLE source of
  // truth `ListRegistry.isSubscribed` so it matches the preference center EXACTLY
  // (categories default to `{}` when there is NO prefs row or NO categories map).
  // This MUST run even when the row is absent/empty: an opt-out list
  // (`defaultOptIn:false`) requires `categories[id] === true` to be subscribed,
  // so absence-of-true (the common "never opted in" case) MUST block — otherwise
  // a contact the preference center shows as "Unsubscribed" would still receive
  // the mail (the two surfaces would disagree, which §2.6 forbids).
  if (category && !getListRegistry().isSubscribed(prefs.categories, category)) {
    return "category_unsubscribed";
  }

  return null;
}
