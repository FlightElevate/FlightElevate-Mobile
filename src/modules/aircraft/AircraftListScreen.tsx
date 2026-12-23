import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl } from 'react-native';

import { useAuth } from '@/modules/auth/AuthContext';
import { Banner, Body, Button, Card, Heading, Screen, SettingsButton, Title } from '@/modules/ui';

import { aircraftLabel, listMyAircraft, listSchoolAircraft } from './api';
import { meter, statusLabel, type PilotAircraft, type SchoolAircraft } from './types';

export default function AircraftListScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [mine, setMine] = useState<PilotAircraft[]>([]);
  const [school, setSchool] = useState<SchoolAircraft[] | null>(null);
  const [offline, setOffline] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [m, s] = await Promise.all([listMyAircraft(), listSchoolAircraft(!!user?.organization_id)]);
    setMine(m.items);
    setOffline(m.fromCache);
    setSchool(s);
  }, [user?.organization_id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  return (
    <Screen
      tab={2}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      actions={<Button size="small" title="Add aircraft" onPress={() => router.push('/aircraft-edit')} disabled={offline} />}>
      <Title right={<SettingsButton />}>Aircraft</Title>
      {offline ? <Banner tone="info">Offline. Showing the aircraft saved on this phone.</Banner> : null}

      <Heading>My aircraft</Heading>
      {mine.length === 0 ? (
        <Body muted>Add the aircraft you fly so you can pick them when logging flights.</Body>
      ) : (
        mine.map((a) => (
          <Pressable key={a.id} onPress={() => router.push({ pathname: '/aircraft-edit', params: { id: String(a.id) } })}>
            <Card>
              <Body style={{ fontWeight: '700' }}>{aircraftLabel(a)}</Body>
              <Body muted>
                {a.aircraft_category} · {a.aircraft_class}
                {a.is_complex ? ' · Complex' : ''}
                {a.is_high_performance ? ' · High performance' : ''}
                {a.is_tailwheel ? ' · Tailwheel' : ''}
              </Body>
            </Card>
          </Pressable>
        ))
      )}

      {user?.organization_id ? (
        <>
          <Heading>{user.organization?.name ?? 'School'} fleet</Heading>
          {!school ? (
            <Body muted>Loading…</Body>
          ) : school.length === 0 ? (
            <Body muted>No school aircraft available.</Body>
          ) : (
            school.map((a) => (
              <Pressable
                key={a.id}
                accessibilityRole="button"
                onPress={() => router.push({ pathname: '/aircraft-detail', params: { id: String(a.id) } })}>
                <Card>
                  <Body style={{ fontWeight: '700' }}>{aircraftLabel(a)}</Body>
                  <Body muted>{[statusLabel(a.status), `Hobbs ${meter(a.current_hobbs)}`].filter(Boolean).join(' · ')}</Body>
                </Card>
              </Pressable>
            ))
          )}
        </>
      ) : null}
    </Screen>
  );
}
