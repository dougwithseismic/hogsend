import { days, defineJourney, sendEmail } from "@hogsend/engine/journeys";

/**
 * Play 2: Usage-Driven Trial Conversion
 *
 * - Immediately exits mid-wait the moment `subscription.created` fires
 * - Tailors messaging to actual product usage (usage milestones vs. quiet trial)
 * - Follows up post-expiry with a win-back offer if they still haven't converted
 */
export const trialConversion = defineJourney({
  meta: {
    id: "trial-conversion",
    name: "Play 2 — Trial to Paid Conversion",
    enabled: true,
    trigger: { event: "trial.started" },
    entryLimit: "once",
    suppress: days(1),
    exitOn: [{ event: "subscription.created" }, { event: "user.deleted" }],
    holdout: { percent: 10 },
    goal: "revenue",
    version: "2026-12-playbook",
  },

  run: async (user, ctx) => {
    await ctx.sleep({ duration: days(4), label: "day-4-check" });

    const { found: hitMilestone } = await ctx.history.hasEvent({
      userId: user.id,
      event: "usage.milestone_reached",
    });

    if (hitMilestone) {
      await ctx.checkpoint("engaged-trial");
      await sendEmail({
        to: user.email,
        userId: user.id,
        journeyStateId: user.stateId,
        journeyName: user.journeyName,
        template: "conversion-usage-milestone",
        subject: "You're already getting value — see what Pro unlocks",
      });
    }

    await ctx.sleep({ duration: days(7), label: "day-11-warning" });

    if (!(await ctx.guard.isSubscribed())) return;

    await sendEmail({
      to: user.email,
      userId: user.id,
      journeyStateId: user.stateId,
      journeyName: user.journeyName,
      template: "conversion-trial-expiring",
      subject: "Your trial ends in 3 days — keep your team running",
      idempotencyLabel: "trial-3d-warning",
    });

    await ctx.sleep({ duration: days(5), label: "post-expiry-check" });

    if (!(await ctx.guard.isSubscribed())) return;

    await sendEmail({
      to: user.email,
      userId: user.id,
      journeyStateId: user.stateId,
      journeyName: user.journeyName,
      template: "conversion-winback-offer",
      subject: "Still deciding? Here's 20% off your first 3 months",
    });
  },
});
