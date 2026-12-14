import type { PlanSummary } from '@/modules/auth/types';

/** Shown in the app instead of pay buttons while pilots subscribe on the website. */
export const SUBSCRIBE_ON_WEB =
  'To subscribe, sign in on the FlightElevate website and choose a plan there. Your plan then works in this app too.';

/**
 * May this app show pay buttons, and if not, what to say instead. Pay buttons need the backend's
 * can_buy (free hours guardrail, checkout switch) and in-app checkout switched on
 * (PILOT_CHECKOUT_IN_APP); the backend refuses checkout from the app otherwise.
 */
export function payState(plan?: PlanSummary): { canBuy: boolean; message: string | null } {
  if (plan && plan.can_buy === false) return { canBuy: false, message: plan.buy_blocked_message ?? null };
  if (!plan?.checkout_in_app_enabled) return { canBuy: false, message: SUBSCRIBE_ON_WEB };
  return { canBuy: true, message: null };
}
