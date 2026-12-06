import {
  days,
  defineJourney,
  hours,
  sendEmail,
} from "@hogsend/engine/journeys";

/**
 * Play 3: Involuntary Churn / Payment Recovery (Dunning)
 *
 * - No holdout: withholding payment-failure notices is lost revenue, not learning
 * - Repeats at most once per 7 days (`entryLimit: "once_per_period"`)
 * - Cancels mid-flight the instant `payment.succeeded` arrives
 */
export const paymentRecovery = defineJourney({
  meta: {
    id: "payment-recovery",
    name: "Play 3 — Payment Recovery (Dunning)",
    enabled: true,
    trigger: { event: "payment.failed" },
    entryLimit: "once_per_period",
    entryPeriod: days(7),
    suppress: hours(4),
    exitOn: [
      { event: "payment.succeeded" },
      { event: "subscription.cancelled" },
      { event: "user.deleted" },
    ],
    goal: "revenue",
    version: "2026-12-playbook",
  },

  run: async (user, ctx) => {
    await sendEmail({
      to: user.email,
      userId: user.id,
      journeyStateId: user.stateId,
      journeyName: user.journeyName,
      template: "churn-payment-failed",
      subject: "Action needed: your latest payment didn't go through",
      idempotencyLabel: "dunning-day-0",
      props: { gracePeriodDays: 4 },
    });

    await ctx.sleep({ duration: days(2), label: "dunning-reminder" });

    await sendEmail({
      to: user.email,
      userId: user.id,
      journeyStateId: user.stateId,
      journeyName: user.journeyName,
      template: "churn-payment-failed",
      subject: "Reminder: update your card to avoid service interruption",
      idempotencyLabel: "dunning-day-2",
      props: { gracePeriodDays: 2 },
    });

    await ctx.sleep({ duration: days(2), label: "dunning-final" });

    await sendEmail({
      to: user.email,
      userId: user.id,
      journeyStateId: user.stateId,
      journeyName: user.journeyName,
      template: "churn-payment-failed",
      subject: "Final notice: your workspace downgrades tomorrow",
      idempotencyLabel: "dunning-day-4",
      props: { gracePeriodDays: 1 },
    });
  },
});
