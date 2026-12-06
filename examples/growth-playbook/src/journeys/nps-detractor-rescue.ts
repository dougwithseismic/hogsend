import {
  days,
  defineJourney,
  hours,
  sendEmail,
} from "@hogsend/engine/journeys";

/**
 * Play 5: 1-Click NPS Survey & Detractor Rescue
 *
 * - Email embeds 1-click semantic `EmailAction` buttons (`nps.submitted { score }`)
 * - Waits durably for the score, sends one reminder with `lookback` gap protection
 * - Branches on the score: detractors (<= 6) emit `nps.detractor` to trigger
 *   founder outreach; promoters (>= 9) get a review/referral ask
 */
export const npsDetractorRescue = defineJourney({
  meta: {
    id: "nps-detractor-rescue",
    name: "Play 5 — NPS Survey & Detractor Rescue",
    enabled: true,
    trigger: { event: "user.signed_up" },
    entryLimit: "once",
    suppress: days(1),
    exitOn: [{ event: "user.deleted" }],
    version: "2026-12-playbook",
  },

  run: async (user, ctx) => {
    await ctx.sleep({ duration: days(14), label: "day-14-nps" });

    if (!(await ctx.guard.isSubscribed())) return;

    await sendEmail({
      to: user.email,
      userId: user.id,
      journeyStateId: user.stateId,
      journeyName: user.journeyName,
      template: "feedback-nps-survey",
      subject: "One-click question: how are we doing so far?",
      idempotencyLabel: "nps-initial",
    });

    let answer = await ctx.waitForEvent({
      event: "nps.submitted",
      timeout: days(3),
      label: "await-nps-score",
    });

    if (answer.timedOut) {
      if (!(await ctx.guard.isSubscribed())) return;

      await sendEmail({
        to: user.email,
        userId: user.id,
        journeyStateId: user.stateId,
        journeyName: user.journeyName,
        template: "feedback-nps-survey",
        subject: "Quick nudge — one click to rate your experience",
        idempotencyLabel: "nps-reminder",
      });

      answer = await ctx.waitForEvent({
        event: "nps.submitted",
        timeout: days(5),
        label: "await-nps-reminder",
        lookback: hours(1),
      });
    }

    if (answer.timedOut) return;

    const score =
      typeof answer.properties?.score === "number"
        ? answer.properties.score
        : null;
    if (score === null) return;

    await ctx.checkpoint(`nps-score-${score}`);

    if (score <= 6) {
      await ctx.trigger({
        event: "nps.detractor",
        userId: user.id,
        properties: { score },
      });
    } else if (score >= 9) {
      await sendEmail({
        to: user.email,
        userId: user.id,
        journeyStateId: user.stateId,
        journeyName: user.journeyName,
        template: "advocacy-review-ask",
        subject: "Thank you — would you mind sharing a quick review?",
      });
    }
  },
});
