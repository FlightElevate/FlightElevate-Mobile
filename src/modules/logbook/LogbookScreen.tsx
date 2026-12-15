import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, Alert, Platform, Pressable, RefreshControl, Text } from 'react-native';

import { useAuth } from '@/modules/auth/AuthContext';
import { PlanCard } from '@/modules/billing/PlanCard';
import { useOnline } from '@/modules/core/useOnline';
import { Banner, Body, Button, Card, Heading, Row, Screen, SettingsButton, Title, useColors } from '@/modules/ui';

import { hours, listEntries } from './api';
import { cardFields } from './cardFields';
import { exportCsv, exportPdf } from './export';
import { flushQueue, getQueue, queuedLabel, removeQueued } from './offlineQueue';
import type { LogbookEntry, QueuedEntry } from './types';

/** The whole logbook is backed up on the phone; the list shows the latest ones to stay fast. */
const SHOWN = 100;

export default function LogbookScreen() {
  const router = useRouter();
  const c = useColors();
  const online = useOnline();
  const { user, refreshUser } = useAuth();
  const [entries, setEntries] = useState<LogbookEntry[]>([]);
  const [queue, setQueue] = useState<QueuedEntry[]>([]);
  const [fromCache, setFromCache] = useState(false);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [exporting, setExporting] = useState<'pdf' | 'csv' | null>(null);

  const load = useCallback(async () => {
    const sent = await flushQueue();
    const [list, q] = await Promise.all([listEntries(), getQueue()]);
    setEntries(list.items);
    setFromCache(list.fromCache);
    setSyncedAt(list.syncedAt);
    setQueue(q);
    if (sent > 0) await refreshUser();
  }, [refreshUser]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // Back online: send anything changed while offline.
  useEffect(() => {
    if (online) void load();
  }, [online, load]);

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([load(), refreshUser()]);
    setRefreshing(false);
  };

  const discard = (item: QueuedEntry) =>
    Alert.alert('Remove this unsent change?', item.error ?? undefined, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          await removeQueued(item.localId);
          setQueue(await getQueue());
        },
      },
    ]);

  const openQueued = (item: QueuedEntry) => {
    if (item.kind === 'update') discard(item);
    else router.push({ pathname: '/log-flight', params: { localId: item.localId } });
  };

  const runExport = async (kind: 'pdf' | 'csv') => {
    setExporting(kind);
    try {
      if (kind === 'pdf') await exportPdf(user?.name ?? 'Pilot');
      else await exportCsv();
    } catch (e) {
      Alert.alert('Export failed', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setExporting(null);
    }
  };

  const chooseExport = () =>
    Alert.alert('Export logbook', 'Made from the logbook saved on this phone, so it works offline.', [
      { text: 'PDF', onPress: () => void runExport('pdf') },
      { text: 'Spreadsheet (CSV)', onPress: () => void runExport('csv') },
      { text: 'Cancel', style: 'cancel' },
    ]);

  const total = entries.reduce((sum, e) => sum + hours(e.total_hours), 0);
  const plan = user?.personal_plan;
  const blocked = plan ? !plan.can_add_logbook_entry : false;

  return (
    <Screen
      tab={1}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      actions={
        <>
          <Button size="small" title="Endorsements" variant="secondary" onPress={() => router.push('/endorsements')} />
          <Button size="small" title="Log a flight" onPress={() => router.push('/log-flight')} disabled={blocked} />
        </>
      }>
      <Title
        right={
          <Row style={{ gap: 4, flexWrap: 'nowrap' }}>
            {/* Export is occasional, so it lives up here as the standard share button, not in the bottom actions. */}
            {entries.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Export logbook"
                hitSlop={12}
                onPress={chooseExport}
                disabled={exporting !== null}
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, padding: 6 })}>
                {exporting !== null ? (
                  <ActivityIndicator color={c.muted} />
                ) : Platform.OS === 'ios' ? (
                  <SymbolView name="square.and.arrow.up" size={24} tintColor={c.muted} />
                ) : (
                  <Text style={{ fontSize: 15, fontWeight: '600', color: c.accent }}>Export</Text>
                )}
              </Pressable>
            ) : null}
            <SettingsButton />
          </Row>
        }>
        Logbook
      </Title>
      <PlanCard plan={plan} compact />
      {!online || fromCache ? (
        <Banner tone="info">
          Offline. Showing the logbook saved on this phone{syncedAt ? ` (updated ${new Date(syncedAt).toLocaleString()})` : ''}.
          Changes are saved here and sent when you are back online.
        </Banner>
      ) : null}


      {queue.length > 0 ? (
        <>
          <Heading>Waiting to send ({queue.length})</Heading>
          {queue.map((q) => (
            <Pressable key={q.localId} onPress={() => openQueued(q)} onLongPress={() => discard(q)}>
              <Card>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Body style={{ fontWeight: '700' }}>{queuedLabel(q)}</Body>
                  {q.kind !== 'update' ? <Body>{q.entry.total_hours.toFixed(1)}</Body> : null}
                </Row>
                {q.error ? (
                  <Body style={{ color: c.danger }}>{q.error} Tap to fix, hold to remove.</Body>
                ) : (
                  <Body muted>Not sent yet{q.kind !== 'update' ? ' · tap to edit' : ''}</Body>
                )}
              </Card>
            </Pressable>
          ))}
        </>
      ) : null}

      <Heading>
        {entries.length} flights · {total.toFixed(1)} hrs
      </Heading>
      {entries.length === 0 ? <Body muted>No entries yet.</Body> : null}
      {entries.length > SHOWN ? <Body muted>Showing your latest {SHOWN}. All {entries.length} are saved on this phone.</Body> : null}
      {entries.slice(0, SHOWN).map((e) => (
        <Pressable key={e.id} onPress={() => router.push({ pathname: '/log-flight', params: { id: String(e.id) } })}>
          <Card>
            <Row style={{ justifyContent: 'space-between' }}>
              <Body style={{ fontWeight: '700' }}>
                {e.flight_date} · {e.aircraft_registration || [e.aircraft_make, e.aircraft_model].filter(Boolean).join(' ') || 'Aircraft'}
              </Body>
              <Body style={{ fontWeight: '700' }}>{hours(e.total_hours).toFixed(1)}</Body>
            </Row>
            <Body muted>
              {[e.route_from, e.route_to].filter(Boolean).join(' → ') || 'Local'}
              {e.route_via ? ` via ${e.route_via}` : ''}
              {e.aircraft_source === 'personal' ? ' · Personal aircraft' : e.aircraft_source === 'school' ? ' · School aircraft' : ''}
              {e.pending ? ' · Edit not sent yet' : ''}
            </Body>
            {/* Every field that has a value (XC, night, PIC, landings…), same as the paper-style logbook */}
            {cardFields(e).length > 0 ? <Body>{cardFields(e).join('  ·  ')}</Body> : null}
            {e.notes ? (
              <Body muted style={{ fontStyle: 'italic' }}>
                {e.notes.length > 140 ? `${e.notes.slice(0, 140)}…` : e.notes}
              </Body>
            ) : null}
          </Card>
        </Pressable>
      ))}

    </Screen>
  );
}
