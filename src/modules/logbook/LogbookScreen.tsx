import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { ActivityIndicator, Alert, Platform, Pressable, RefreshControl, Text } from 'react-native';

import { useAuth } from '@/modules/auth/AuthContext';
import { PlanCard } from '@/modules/billing/PlanCard';
import { ApiError } from '@/modules/core/api';
import { useOnline } from '@/modules/core/useOnline';
import { Banner, Body, Button, Card, Heading, Row, Screen, SettingsButton, Title, useColors } from '@/modules/ui';

import { cachedEntries, hours, listEntries } from './api';
import { cardFields } from './cardFields';
import {
  confirmDraft,
  confirmedOnly,
  isImportDraft,
  openDuplicate,
  otherWarnings,
  problemText,
  resolveDuplicate,
  sourceLabel,
  type DuplicateAction,
} from './drafts';
import { exportCsv, exportPdf } from './export';
import { flushQueue, getQueue, queuedLabel, removeQueued } from './offlineQueue';
import type { LogbookEntry, QueuedEntry } from './types';

/** The whole logbook is backed up on the phone; the list shows the latest ones to stay fast. */
const SHOWN = 100;
/** Imported drafts are reviewed a page at a time; big imports are easier on the website. */
const DRAFTS_SHOWN = 50;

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
  /** Id of the draft being confirmed or resolved. */
  const [busyId, setBusyId] = useState<number | null>(null);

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

  const chooseExport = () => {
    if (flights.length === 0) {
      Alert.alert('Nothing to export yet', 'Log or import a flight first. Then you can export your logbook as a PDF or a spreadsheet.');
      return;
    }
    Alert.alert(
      'Export logbook',
      `Made from the logbook saved on this phone, so it works offline.${drafts.length > 0 ? ' Imported drafts are left out until you confirm them.' : ''}`,
      [
        { text: 'PDF', onPress: () => void runExport('pdf') },
        { text: 'Spreadsheet (CSV)', onPress: () => void runExport('csv') },
        { text: 'Cancel', style: 'cancel' },
      ],
    );
  };

  // Imported drafts are listed for review but don't count until confirmed (same as the website).
  const drafts = entries.filter(isImportDraft);
  const flights = confirmedOnly(entries);
  const total = flights.reduce((sum, e) => sum + hours(e.total_hours), 0);

  const confirm = async (e: LogbookEntry) => {
    setBusyId(e.id);
    try {
      await confirmDraft(e.id);
      // The phone's copy is already updated, so the next draft is ready without re-downloading the logbook.
      setEntries(await cachedEntries());
      await refreshUser(); // free logbook hours changed
    } catch (err) {
      if (err instanceof ApiError && err.code === 'logbook_limit_reached') {
        Alert.alert('Free logbook hours used up', err.message, [
          { text: 'Not now', style: 'cancel' },
          { text: 'See plans', onPress: () => router.push('/plans') },
        ]);
      } else {
        Alert.alert(
          'Not confirmed yet',
          `${problemText(err)}${err instanceof ApiError && err.status === 422 ? ' Tap the flight to fix it.' : ''}`,
        );
      }
    } finally {
      setBusyId(null);
    }
  };

  const resolve = async (e: LogbookEntry, action: DuplicateAction) => {
    setBusyId(e.id);
    try {
      await resolveDuplicate(e.id, action);
      // A merge changes the existing entry on the server, so fetch it; otherwise the phone's copy is current.
      if (action === 'merge') await load();
      else setEntries(await cachedEntries());
    } catch (err) {
      Alert.alert('Could not update this flight', problemText(err));
    } finally {
      setBusyId(null);
    }
  };

  // Android alerts show at most 3 buttons, so there Cancel is a tap outside the alert.
  const chooseDuplicate = (e: LogbookEntry) =>
    Alert.alert(
      'Is this flight already in your logbook?',
      `${openDuplicate(e)?.message ?? ''}\n\nMerge fills the empty fields of your existing entry from the import. Discard keeps your entry as it is.`.trim(),
      [
        { text: 'No, keep both', onPress: () => void resolve(e, 'keep_both') },
        { text: 'Yes, merge', onPress: () => void resolve(e, 'merge') },
        { text: 'Yes, discard import', style: 'destructive', onPress: () => void resolve(e, 'discard') },
        ...(Platform.OS === 'ios' ? [{ text: 'Cancel', style: 'cancel' as const }] : []),
      ],
      { cancelable: true },
    );

  const open = (e: LogbookEntry) => router.push({ pathname: '/log-flight', params: { id: String(e.id) } });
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
            {/* Import and export are occasional, so they live up here, not in the bottom actions.
                Always shown, also with an empty logbook, so they can be found. */}
            <HeaderIcon label="Import logbook" text="Import" symbol="square.and.arrow.down" onPress={() => router.push('/logbook-import')} />
            <HeaderIcon label="Export logbook" text="Export" symbol="square.and.arrow.up" onPress={chooseExport} busy={exporting !== null} />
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

      {drafts.length > 0 ? (
        <>
          <Heading>Imported drafts to review ({drafts.length})</Heading>
          <Body muted>
            They don't count in your totals or exports until you confirm them. Tap a draft to
            check or fix it.{!online ? ' Connect to the internet to confirm.' : ''}
          </Body>
          {drafts.length > DRAFTS_SHOWN ? (
            <Body muted>Showing {DRAFTS_SHOWN} of {drafts.length}. For a big import, the website's review page is quicker.</Body>
          ) : null}
          {drafts.slice(0, DRAFTS_SHOWN).map((e) => {
            const dup = openDuplicate(e);
            const notes = otherWarnings(e);
            const busy = busyId === e.id;
            return (
              <Pressable key={e.id} onPress={() => open(e)}>
                <Card style={{ borderColor: c.warning }}>
                  <Body style={{ color: c.warning, fontWeight: '700' }}>Draft · imported from {sourceLabel(e.import_source)}</Body>
                  <EntryDetails e={e} />
                  {dup ? <Body style={{ color: c.danger }}>{dup.message ?? 'Possible duplicate of a flight already in your logbook.'}</Body> : null}
                  {notes.map((n, i) => (
                    <Body key={i} style={{ color: c.warning }}>
                      {n}
                    </Body>
                  ))}
                  <Row style={{ justifyContent: 'flex-end' }}>
                    {dup ? (
                      <Button size="small" title="Resolve duplicate" onPress={() => chooseDuplicate(e)} loading={busy} disabled={!online || busyId !== null} />
                    ) : (
                      <Button size="small" title="Confirm" onPress={() => void confirm(e)} loading={busy} disabled={!online || busyId !== null || !!e.pending} />
                    )}
                  </Row>
                  {e.pending ? <Body muted>Your edit is waiting to be sent. Confirm once it's sent.</Body> : null}
                </Card>
              </Pressable>
            );
          })}
        </>
      ) : null}

      <Heading>
        {flights.length} flights · {total.toFixed(1)} hrs
      </Heading>
      {flights.length === 0 ? (
        <Card>
          <Body style={{ fontWeight: '700' }}>No flights yet</Body>
          <Body muted>Add a flight by hand, or bring your logbook over from ForeFlight, LogTen, MyFlightbook or a spreadsheet.</Body>
          <Row>
            <Button size="small" title="Log a flight" onPress={() => router.push('/log-flight')} disabled={blocked} />
            <Button size="small" title="Import logbook" variant="secondary" onPress={() => router.push('/logbook-import')} />
          </Row>
        </Card>
      ) : null}
      {flights.length > SHOWN ? <Body muted>Showing your latest {SHOWN}. All {flights.length} are saved on this phone.</Body> : null}
      {flights.slice(0, SHOWN).map((e) => (
        <Pressable key={e.id} onPress={() => open(e)}>
          <Card>
            <EntryDetails e={e} />
          </Card>
        </Pressable>
      ))}

    </Screen>
  );
}

/** A button at the top right, next to the Settings gear. Android has no SF Symbols, so it shows the word. */
function HeaderIcon({ label, text, symbol, onPress, busy }: { label: string; text: string; symbol: SymbolViewProps['name']; onPress: () => void; busy?: boolean }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={{ top: 12, bottom: 12, left: 4, right: 4 }}
      onPress={onPress}
      disabled={busy}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, padding: 6 })}>
      {busy ? (
        <ActivityIndicator color={c.muted} />
      ) : Platform.OS === 'ios' ? (
        <SymbolView name={symbol} size={24} tintColor={c.muted} />
      ) : (
        <Text style={{ fontSize: 15, fontWeight: '600', color: c.accent }}>{text}</Text>
      )}
    </Pressable>
  );
}

/** Date, aircraft, total, route and every filled-in field: the same on a flight card and a draft card. */
function EntryDetails({ e }: { e: LogbookEntry }) {
  const fields = cardFields(e);
  return (
    <>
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
      {fields.length > 0 ? <Body>{fields.join('  ·  ')}</Body> : null}
      {e.notes ? (
        <Body muted style={{ fontStyle: 'italic' }}>
          {e.notes.length > 140 ? `${e.notes.slice(0, 140)}…` : e.notes}
        </Body>
      ) : null}
    </>
  );
}
