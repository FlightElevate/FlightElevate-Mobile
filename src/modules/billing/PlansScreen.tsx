import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';

import { useAuth } from '@/modules/auth/AuthContext';
import { errorText } from '@/modules/core/api';
import { Banner, Body, Button, Card, Chip, ErrorText, Heading, Row, Screen, Title } from '@/modules/ui';

import { fetchPayments, fetchPlans, openPortal, startCheckout, type PilotPlan, type PlanPayment } from './api';
import { payState } from './subscribeOnWeb';

const money = (n: number) => `$${n.toFixed(2)}`;
const STATUS: Record<string, string> = { paid: 'Paid', partially_refunded: 'Partly refunded', refunded: 'Refunded' };
// Only open plain https links (Stripe receipts)
const safeHttps = (url: string | null) => (url && url.toLowerCase().startsWith('https://') ? url : null);

/**
 * Choose or manage a personal plan (pilots with no school). Payment happens on Stripe's secure
 * page; when it is done the plan is switched on by the backend and this screen refreshes.
 * Before App Store release, Apple in-app purchase is added next to this.
 */
export default function PlansScreen() {
  const { user, refreshUser } = useAuth();
  const [plans, setPlans] = useState<PilotPlan[]>([]);
  const [interval, setInterval] = useState<'month' | 'year'>('year');
  const [busy, setBusy] = useState<number | 'portal' | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [payments, setPayments] = useState<PlanPayment[]>([]);

  const load = async () => {
    try {
      const res = await fetchPlans();
      setPlans(res.plans);
      if (!res.plans.some((p) => p.interval === 'year') && res.plans.some((p) => p.interval === 'month')) setInterval('month');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // Payment history is extra here: if it can't load, the rest of the screen still works.
    fetchPayments().then((r) => setPayments(r.payments)).catch(() => setPayments([]));
  }, []);

  const current = user?.personal_plan;
  const hasPlan = !!current?.plan;
  // Free for now: every pilot has the full Logbook + Maps bundle and nothing can be bought.
  const freeAccess = !!current?.free_access;
  // Under the free hours, checkout switched off, or the iOS app before Apple in-app purchase:
  // no pay buttons (the backend refuses anyway).
  const { canBuy, message: blockedMessage } = payState(current);
  const shown = plans.filter((p) => p.interval === interval);

  const buy = async (p: PilotPlan) => {
    setBusy(p.id);
    setError(null);
    try {
      await WebBrowser.openBrowserAsync(await startCheckout(p.id));
      await refreshUser();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const manage = async () => {
    setBusy('portal');
    setError(null);
    try {
      await WebBrowser.openBrowserAsync(await openPortal());
      await refreshUser();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  if (current && !current.is_personal) {
    return (
      <Screen>
        <Title>Plans</Title>
        <Body muted>Your school covers your plan.</Body>
      </Screen>
    );
  }

  return (
    <Screen edgeToEdge actions={hasPlan ? <Button title="Manage plan" onPress={manage} loading={busy === 'portal'} /> : undefined}>
      <Title>Plans</Title>
      {freeAccess ? (
        <>
          <Banner tone="info">Your plan: Logbook + Maps, free for now.</Banner>
          <Body muted>
            {current?.free_access_message ||
              'FlightElevate is free for pilots right now: unlimited logbook and the aviation map are included at no charge.'}
          </Body>
          <Body muted>We will tell you before any paid plan applies.</Body>
        </>
      ) : hasPlan ? (
        <>
          <Banner tone="info">You are on the {current?.plan === 'bundle' ? 'Logbook + Maps' : current?.plan} plan.</Banner>
        </>
      ) : (
        <>
          <Body muted>
            Your first {current?.free_logbook_hours ?? 300} logbook hours are free. A plan keeps your logbook unlimited.
          </Body>
          {(current?.extra_free_hours ?? 0) > 0 ? (
            <Banner tone="info">You have an offer: {current?.extra_free_hours} extra free logbook hours.</Banner>
          ) : null}
          {!canBuy && blockedMessage ? <Banner tone="info">{blockedMessage}</Banner> : null}
          <Row>
            <Chip label="Yearly" selected={interval === 'year'} onPress={() => setInterval('year')} />
            <Chip label="Monthly" selected={interval === 'month'} onPress={() => setInterval('month')} />
          </Row>
          {!loading && shown.length === 0 ? <Body muted>Plans are not available yet.</Body> : null}
          {shown.map((p) => (
            <Card key={p.id}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Body style={{ fontWeight: '700' }}>{p.title.replace(/\s*\((Monthly|Yearly)\)$/, '')}</Body>
                <Body style={{ fontWeight: '700' }}>
                  {money(p.price)}/{p.interval === 'year' ? 'yr' : 'mo'}
                </Body>
              </Row>
              {p.description ? <Body muted>{p.description}</Body> : null}
              {canBuy ? (
                <Row style={{ justifyContent: 'flex-end' }}>
                  <Button title="Choose" onPress={() => buy(p)} loading={busy === p.id} disabled={busy !== null} />
                </Row>
              ) : null}
            </Card>
          ))}
          {canBuy ? <Body muted>Payment is handled securely by Stripe. Cancel any time.</Body> : null}
        </>
      )}
      {payments.length > 0 ? (
        <>
          <Heading>Payments</Heading>
          {payments.map((p) => {
            const receipt = safeHttps(p.receipt_url);
            return (
              <Card key={p.id}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Body style={{ fontWeight: '700' }}>{money(p.amount)}</Body>
                  <Body muted>{STATUS[p.status] ?? p.status}</Body>
                </Row>
                <Body muted>
                  {[p.created_at ? new Date(p.created_at).toLocaleDateString() : null, p.description || 'FlightElevate plan']
                    .filter(Boolean)
                    .join(' · ')}
                </Body>
                {p.amount_refunded > 0 ? <Body muted>{money(p.amount_refunded)} refunded</Body> : null}
                {receipt ? (
                  <Row style={{ justifyContent: 'flex-end' }}>
                    <Button title="Receipt" variant="secondary" size="small" onPress={() => void WebBrowser.openBrowserAsync(receipt)} />
                  </Row>
                ) : null}
              </Card>
            );
          })}
        </>
      ) : null}
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
