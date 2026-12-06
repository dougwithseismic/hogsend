import {
  bucketEntered,
  days,
  defineJourney,
  sendEmail,
} from "@hogsend/engine/journeys";

/**
 * Play 4: Real-Time Dormancy Win-Back
 *
 * - Triggered automatically when a contact enters the `went-dormant` Bucket
 * - Exits the moment the user comes back (`app.active`)
 * - Re-checks `ctx.guard.isSubscribed()` after multi-day waits
 */
export const dormancyWinback = defineJourney({
  meta: {
    id: "dormancy-winback",
    name: "Play 4 — Dormancy Win-Back",
    enabled: true,
    trigger: bucketEntered("went-dormant"),
    entryLimit: "once_per_period",
    entryPeriod: days(30),
    suppress: days(1),
    exitOn: [{ event: "app.active" }, { event: "user.deleted" }],
    version: "2026-12-playbook",
  },

  run: async (user, ctx) => {
    await sendEmail({
      to: user.email,
      userId: user.id,
      journeyStateId: user.stateId,
      journeyName: user.journeyName,
      template: "reactivation-checkin",
      subject: "Your workspace has been quiet — anything we can unblock?",
    });

    await ctx.sleep({ duration: days(5), label: "winback-followup" });

    if (!(await ctx.guard.isSubscribed())) {
      await ctx.checkpoint("stopped-unsubscribed");
      return;
    }

    await sendEmail({
      to: user.email,
      userId: user.id,
      journeyStateId: user.stateId,
      journeyName: user.journeyName,
      template: "reactivation-final-nudge",
      subject:
        "We'll pause check-ins — here's what shipped while you were away",
    });
  },
});
