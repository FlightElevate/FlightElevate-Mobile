import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, Pressable, RefreshControl } from 'react-native';

import { Banner, Body, Button, Card, Chip, Heading, Row, Screen, Title, useColors } from '@/modules/ui';

import { useAuth } from '@/modules/auth/AuthContext';

import { endorsementAccess, endorsementDate, exportEndorsements, listEndorsements } from './api';
import type { Endorsement, EndorsementAccess, EndorsementView } from './types';

/**
 * The pilot's own endorsements first. People who may sign also get Requests and Given, and school
 * admins their school's list; the server decides who (same as the website).
 */
export default function EndorsementsScreen() {
  const router = useRouter();
  const c = useColors();
  const { user } = useAuth();
  const [view, setView] = useState<EndorsementView>('received');
  const [access, setAccess] = useState<EndorsementAccess | null>(null);
  const [waiting, setWaiting] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [items, setItems] = useState<Endorsement[]>([]);
  const [fromCache, setFromCache] = useState(false);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [res, a] = await Promise.all([listEndorsements(view), endorsementAccess()]);
    if (a) setAccess(a);
    const requests = view === 'requests' ? res : a?.can_sign ? await listEndorsements('requests') : null;
    return { res, waiting: requests?.items.length ?? 0 };
  }, [view]);

  const show = useCallback(({ res, waiting: n }: Awaited<ReturnType<typeof load>>) => {
    setItems(res.items);
    setFromCache(res.fromCache);
    setSyncedAt(res.syncedAt);
    setError(res.error ?? null);
    setWaiting(n);
  }, []);

  useFocusEffect(
    useCallback(() => {
      let live = true; // a slow answer for the list just left must not replace this one
      void load().then((r) => live && show(r));
      return () => {
        live = false;
      };
    }, [load, show]),
  );

  const choose = (v: EndorsementView) => {
    if (v === view) return;
    setItems([]);
    setError(null);
    setFromCache(false);
    setView(v);
  };

  const runExport = async () => {
    setExporting(true);
    try {
      await exportEndorsements(items, view);
    } catch (e) {
      Alert.alert('Export failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setExporting(false);
    }
  };

  const refresh = async () => {
    setRefreshing(true);
    show(await load());
    setRefreshing(false);
  };

  const signed = items.filter((e) => e.status === 'signed');
  const pending = items.filter((e) => e.status === 'pending');
  const declined = items.filter((e) => e.status === 'declined');

  const row = (e: Endorsement) => (
    <Pressable key={e.id} onPress={() => router.push({ pathname: '/endorsement', params: { id: String(e.id), view } })}>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Body style={{ fontWeight: '700', flexShrink: 1 }}>{e.title}</Body>
          <Body muted>{endorsementDate(e)}</Body>
        </Row>
        <Body muted>
          {[view === 'received' ? null : e.pilotName, e.far, e.status === 'signed' ? e.instructorName : e.requestedInstructorName ? `Requested from ${e.requestedInstructorName}` : null]
            .filter(Boolean)
            .join(' · ')}
        </Body>
        {e.status === 'declined' ? <Body style={{ color: c.danger }}>Declined</Body> : null}
      </Card>
    </Pressable>
  );

  return (
    <Screen
      edgeToEdge
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      actions={
        <>
          {items.length > 0 ? <Button size="small" variant="secondary" title="Export CSV" onPress={() => void runExport()} loading={exporting} /> : null}
          <Button size="small" title={access?.can_sign ? 'Request or give' : 'Request endorsement'} onPress={() => router.push('/endorsement-new')} />
        </>
      }>
      <Title>Endorsements</Title>
      {access?.can_sign || access?.org_view ? (
        <Row>
          <Chip label="Received" selected={view === 'received'} onPress={() => choose('received')} />
          {access.can_sign ? <Chip label={waiting ? `Requests (${waiting})` : 'Requests'} selected={view === 'requests'} onPress={() => choose('requests')} /> : null}
          {access.can_sign ? <Chip label="Given" selected={view === 'given'} onPress={() => choose('given')} /> : null}
          {access.org_view ? <Chip label={user?.organization?.name ?? 'School'} selected={view === 'org'} onPress={() => choose('org')} /> : null}
        </Row>
      ) : null}
      {fromCache && view === 'org' ? <Banner tone="info">{error}</Banner> : fromCache ? (
        <Banner tone="info">
          {error} Showing the endorsements saved on this phone{syncedAt ? ` (updated ${new Date(syncedAt).toLocaleString()})` : ''}.
        </Banner>
      ) : null}

      {view !== 'requests' ? (
        <>
          <Heading>Signed ({signed.length})</Heading>
          {signed.length === 0 ? (
            <Body muted>{view === 'given' ? 'You haven’t given any endorsements yet.' : view === 'org' ? 'None issued under this school yet.' : 'No signed endorsements yet.'}</Body>
          ) : (
            signed.map(row)
          )}
        </>
      ) : pending.length === 0 ? (
        <Body muted>No requests are waiting for your signature.</Body>
      ) : null}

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

    </Screen>
  );
}
