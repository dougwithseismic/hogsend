import {
  days,
  defineJourney,
  hours,
  sendEmail,
} from "@hogsend/engine/journeys";

/**
 * Play 1: Behavioral Onboarding
 *
 * - 10% deterministic holdout (`holdout: { percent: 10 }`) to measure causal lift
 * - Deterministic A/B subject test (`ctx.variant`) replayed identically on restart
 * - Waits for `project.created` with a 48h timeout, then branches on real activation
 * - Respects recipient local business hours (`ctx.when.nextLocal`) for follow-ups
 */
export const behavioralOnboarding = defineJourney({
  meta: {
    id: "behavioral-onboarding",
    name: "Play 1 — Behavioral Onboarding",
    enabled: true,
    trigger: { event: "user.signed_up" },
    entryLimit: "once",
    suppress: hours(12),
    exitOn: [{ event: "user.deleted" }],
    holdout: { percent: 10 },
    goal: "revenue",
    version: "2026-12-playbook",
  },

  run: async (user, ctx) => {
    const subjectArm = await ctx.variant("welcome-subject", [
      "quickstart",
      "outcome",
    ]);

    await sendEmail({
      to: user.email,
      userId: user.id,
      journeyStateId: user.stateId,
      journeyName: user.journeyName,
      template: "activation-quickstart",
      subject:
        subjectArm === "outcome"
          ? "Ship your first lifecycle journey in 10 minutes"
          : "Welcome — let's get your workspace set up",
    });

    const created = await ctx.waitForEvent({
      event: "project.created",
      timeout: days(2),
      label: "await-first-project",
    });

    if (created.timedOut) {
      await ctx.checkpoint("stalled-before-setup");
      const sendAt = await ctx.when.nextLocal(9, 30);
      await ctx.sleepUntil(sendAt, { label: "local-morning-nudge" });

      if (!(await ctx.guard.isSubscribed())) return;

      await sendEmail({
        to: user.email,
        userId: user.id,
        journeyStateId: user.stateId,
        journeyName: user.journeyName,
        template: "activation-nudge",
        subject: "Stuck on setup? Start from a working 1-command template",
      });
      return;
    }

    await ctx.checkpoint("activated-first-project");
    await ctx.sleep({ duration: days(1), label: "post-activation" });

    if (!(await ctx.guard.isSubscribed())) return;

    await sendEmail({
      to: user.email,
      userId: user.id,
      journeyStateId: user.stateId,
      journeyName: user.journeyName,
      template: "activation-feature-highlight",
      subject: "Nice work — 3 power workflows to wire up next",
    });
  },
});
