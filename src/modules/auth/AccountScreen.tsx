import { PlanCard } from '@/modules/billing/PlanCard';
import MapDataCard from '@/modules/maps/MapDataCard';
import { Body, Button, Card, Heading, Screen } from '@/modules/ui';

import { useAuth } from './AuthContext';

export default function AccountScreen() {
  const { user, signOut } = useAuth();
  return (
    <Screen edgeToEdge actions={<Button title="Sign out" variant="danger" onPress={() => void signOut()} />}>
      <Heading>Account</Heading>
      <Card>
        <Body style={{ fontWeight: '700' }}>{user?.name}</Body>
        {user?.email ? <Body muted>{user.email}</Body> : null}
        <Body muted>{user?.organization?.name ? `School: ${user.organization.name}` : 'Personal account (no school)'}</Body>
      </Card>
      <Heading>Plan</Heading>
      {user?.personal_plan?.is_personal ? <PlanCard plan={user.personal_plan} /> : <Body muted>Covered by your school.</Body>}
      {user?.can_use_map ? <MapDataCard /> : null}
    </Screen>
  );
}
