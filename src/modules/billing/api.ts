import { api } from '@/modules/core/api';
import type { PlanSummary } from '@/modules/auth/types';

/** A pilot plan as Super Admin priced it in Subscription Plans. */
export type PilotPlan = {
  id: number;
  plan: 'logbook' | 'bundle' | 'maps';
  interval: 'month' | 'year';
  title: string;
  description: string | null;
  price: number;
  currency: string;
};

export async function fetchPlans(): Promise<{ plans: PilotPlan[]; current: PlanSummary }> {
  const { data } = await api<{ plans: PilotPlan[]; current: PlanSummary }>('/pilot-app/plans');
  return data;
}

/** A Stripe Checkout page on FlightElevate's account. The plan switches on when Stripe confirms. */
export async function startCheckout(planId: number): Promise<string> {
  const { data } = await api<{ url: string }>('/pilot-app/checkout', { method: 'POST', body: { plan_id: planId } });
  return data.url;
}

/** Stripe's page to change card, switch plan or cancel. */
export async function openPortal(): Promise<string> {
  const { data } = await api<{ url: string }>('/pilot-app/billing-portal', { method: 'POST' });
  return data.url;
}
