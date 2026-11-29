import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl } from 'react-native';

import { Banner, Body, Card, Heading, Row, Screen, Title, useColors } from '@/modules/ui';

import { endorsementDate, listReceived } from './api';
import type { Endorsement } from './types';

/** Endorsements the pilot has received or requested. Saved on the phone for offline use. */
export default function EndorsementsScreen() {
  const router = useRouter();
  const c = useColors();
  const [items, setItems] = useState<Endorsement[]>([]);
  const [fromCache, setFromCache] = useState(false);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const res = await listReceived();
    setItems(res.items);
    setFromCache(res.fromCache);
    setSyncedAt(res.syncedAt);
  }, []);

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

  const signed = items.filter((e) => e.status === 'signed');
  const pending = items.filter((e) => e.status === 'pending');
  const declined = items.filter((e) => e.status === 'declined');

  const row = (e: Endorsement) => (
    <Pressable key={e.id} onPress={() => router.push({ pathname: '/endorsement', params: { id: String(e.id) } })}>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Body style={{ fontWeight: '700', flexShrink: 1 }}>{e.title}</Body>
          <Body muted>{endorsementDate(e)}</Body>
        </Row>
        <Body muted>
          {[e.far, e.status === 'signed' ? e.instructorName : e.requestedInstructorName ? `Requested from ${e.requestedInstructorName}` : null]
            .filter(Boolean)
            .join(' · ')}
        </Body>
        {e.status === 'declined' ? <Body style={{ color: c.danger }}>Declined</Body> : null}
      </Card>
    </Pressable>
  );

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      <Title>Endorsements</Title>
      {fromCache ? (
        <Banner tone="info">
          Offline. Showing the endorsements saved on this phone{syncedAt ? ` (updated ${new Date(syncedAt).toLocaleString()})` : ''}.
        </Banner>
      ) : null}

      <Heading>Signed ({signed.length})</Heading>
      {signed.length === 0 ? <Body muted>No signed endorsements yet.</Body> : signed.map(row)}

      {pending.length > 0 ? (
        <>
          <Heading>Requested ({pending.length})</Heading>
          {pending.map(row)}
        </>
      ) : null}

      {declined.length > 0 ? (
        <>
          <Heading>Declined ({declined.length})</Heading>
          {declined.map(row)}
        </>
      ) : null}

      <Body muted>Requesting an endorsement from an instructor is available on the website for now.</Body>
    </Screen>
  );
}
