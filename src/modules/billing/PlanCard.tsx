import { useRouter } from 'expo-router';
import { Platform } from 'react-native';

import type { PlanSummary } from '@/modules/auth/types';
import { Banner, Body, Button, Card, Row } from '@/modules/ui';

const PLAN_NAMES: Record<string, string> = { logbook: 'Logbook', maps: 'Maps', bundle: 'Logbook + Maps' };

/**
 * Where a pilot with no school stands: free hours used, or their plan.
 * School members are covered by their school and see nothing here.
 * "Choose a plan" / "Manage plan" open the Plans screen (Stripe).
 */
export function PlanCard({ plan, compact }: { plan?: PlanSummary; compact?: boolean }) {
  const router = useRouter();
  if (!plan || !plan.is_personal) return null;

  if (plan.plan) {
    if (compact) return null;
    return (
      <Card>
        <Body style={{ fontWeight: '700' }}>{PLAN_NAMES[plan.plan] ?? plan.plan} plan</Body>
        {plan.plan_ends_at ? <Body muted>Paid through {new Date(plan.plan_ends_at).toLocaleDateString()}</Body> : null}
        <Row style={{ justifyContent: 'flex-end' }}><Button title="Manage plan" variant="secondary" onPress={() => router.push('/plans')} /></Row>
      </Card>
    );
  }

  const used = plan.logged_hours ?? 0;
  const free = plan.free_logbook_hours;
  if (!plan.can_add_logbook_entry) {
    const iosBlocked = Platform.OS === 'ios' && !plan.checkout_ios_enabled;
    const canBuy = (plan.can_buy ?? true) && !iosBlocked;
    const blockedMessage = iosBlocked ? 'Plans are not available in the iOS app yet.' : plan.buy_blocked_message;
    return (
      <>
        <Banner>
          You have used your {free} free logbook hours. Your entries are safe and you can still view and export them. A
          plan is needed to add new entries.
        </Banner>
        {canBuy ? (
          <Row style={{ justifyContent: 'flex-end' }}><Button title="Choose a plan" onPress={() => router.push('/plans')} /></Row>
        ) : blockedMessage ? (
          <Body muted>{blockedMessage}</Body>
        ) : null}
      </>
    );
  }
  return (
    <>
      <Banner tone="info">
        Free logbook: {used.toFixed(1)} of {free} hours used.
      </Banner>
      {compact ? null : <Row style={{ justifyContent: 'flex-end' }}><Button title="See plans" variant="secondary" onPress={() => router.push('/plans')} /></Row>}
    </>
  );
}
