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

/** One of the signed-in person's own plan payments (their personal billing, never a school's). */
export type PlanPayment = {
  id: string;
  created_at: string | null;
  description: string | null;
  currency: string;
  amount: number;
  amount_refunded: number;
  status: 'paid' | 'partially_refunded' | 'refunded' | string;
  receipt_url: string | null;
};

export async function fetchPayments(): Promise<{ payments: PlanPayment[]; can_manage: boolean }> {
  const { data } = await api<{ payments: PlanPayment[]; can_manage: boolean }>('/pilot-app/payments');
  return data;
}
