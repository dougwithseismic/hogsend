import { behavioralOnboarding } from "./behavioral-onboarding.js";
import { dormancyWinback } from "./dormancy-winback.js";
import { expansionReferral } from "./expansion-referral.js";
import { npsDetractorRescue } from "./nps-detractor-rescue.js";
import { paymentRecovery } from "./payment-recovery.js";
import { trialConversion } from "./trial-conversion.js";

export {
  behavioralOnboarding,
  dormancyWinback,
  expansionReferral,
  npsDetractorRescue,
  paymentRecovery,
  trialConversion,
};

export const journeys = [
  behavioralOnboarding,
  trialConversion,
  paymentRecovery,
  dormancyWinback,
  npsDetractorRescue,
  expansionReferral,
];
