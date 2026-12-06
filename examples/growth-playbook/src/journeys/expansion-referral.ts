import {
  bucketEntered,
  days,
  defineJourney,
  sendEmail,
  sendFeedItem,
} from "@hogsend/engine/journeys";

/**
 * Play 6: Power-User Milestone & Expansion Loop
 *
 * - Triggered when a user enters the real-time `power-users` Bucket
 * - Coordinates across channels: sends an in-app celebration feed item AND
 *   a follow-up referral invite email 2 days later
 */
export const expansionReferral = defineJourney({
  meta: {
    id: "expansion-referral",
    name: "Play 6 — Power-User Expansion & Referral",
    enabled: true,
    trigger: bucketEntered("power-users"),
    entryLimit: "once",
    suppress: days(1),
    exitOn: [{ event: "user.deleted" }],
    version: "2026-12-playbook",
  },

  run: async (user, ctx) => {
    await sendFeedItem({
      userId: user.id,
      title: "Power-user milestone unlocked",
      body: "You've completed 10+ workflows this week. Invite a teammate to unlock bonus quota.",
      ctaLabel: "Share invite link",
      ctaUrl: "https://app.example.com/referrals",
      category: "milestone",
    });

    await ctx.sleep({ duration: days(2), label: "referral-ask-delay" });

    if (!(await ctx.guard.isSubscribed())) return;

    await sendEmail({
      to: user.email,
      userId: user.id,
      journeyStateId: user.stateId,
      journeyName: user.journeyName,
      template: "retention-achievement",
      subject: "You're in the top 5% of teams — share your invite link",
    });
  },
});
