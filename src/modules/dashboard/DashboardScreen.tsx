import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { useAuth } from '@/modules/auth/AuthContext';
import { PlanCard } from '@/modules/billing/PlanCard';
import { DocumentsLink } from '@/modules/documents/DocumentsLink';
import { Banner, Body, Card, Screen, SettingsButton, Title, useColors } from '@/modules/ui';

import { fetchTotals, type Totals } from './api';

/**
 * Logbook dashboard: the same Totals card as the website logbook (Total Flight Time, then
 * Aircraft, Conditions, Role, Operations; empty rows hidden). Lifetime totals of the pilot's own
 * logbook, every school included. Saved on the phone for offline use.
 * Rows have thin lines between them; one column on phones, two on iPad / wide screens.
 */
type Row = [key: string, label: string, isHours: boolean];
const SECTIONS: { title: string; rows: Row[] }[] = [
  {
    title: 'Aircraft',
    rows: [
      ['asel_hours', 'Single Engine Land', true],
      ['ases_hours', 'Single Engine Sea', true],
      ['amel_hours', 'Multi Engine Land', true],
      ['ames_hours', 'Multi Engine Sea', true],
      ['helicopter_hours', 'Rotorcraft Helicopter', true],
      ['turbine_hours', 'Turbine', true],
      ['tailwheel_hours', 'Tailwheel', true],
      ['glider_hours', 'Glider', true],
    ],
  },
  {
    title: 'Conditions',
    rows: [
      ['night_hours', 'Night', true],
      ['actual_instrument_hours', 'Actual Instrument', true],
      ['simulated_instrument_hours', 'Simulated Instrument', true],
      ['flight_simulator_hours', 'Flight Simulator', true],
      ['cross_country_hours', 'Cross Country', true],
    ],
  },
  {
    title: 'Role',
    rows: [
      ['pic_hours', 'Pilot in Command', true],
      ['sic_hours', 'Second in Command', true],
      ['solo_hours', 'Solo', true],
      ['dual_hours', 'Dual Received', true],
      ['dual_given_hours', 'Dual Given', true],
    ],
  },
  {
    title: 'Operations',
    rows: [
      ['approach_count', 'Approaches', false],
      ['takeoffs_day', 'Takeoffs (Day)', false],
      ['takeoffs_night', 'Takeoffs (Night)', false],
      ['landings_day', 'Landings (Day)', false],
      ['landings_night', 'Landings (Night)', false],
    ],
  },
];

const num = (v: unknown) => parseFloat(String(v ?? 0)) || 0;

export default function DashboardScreen() {
  const c = useColors();
  const { width } = useWindowDimensions();
  const { user, refreshUser } = useAuth();
  const [totals, setTotals] = useState<Totals | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const res = await fetchTotals();
    setTotals(res.totals);
    setFromCache(res.fromCache);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([load(), refreshUser()]);
    setRefreshing(false);
  };

  const sections = totals
    ? SECTIONS.map((s) => ({ ...s, rows: s.rows.filter(([k]) => num(totals[k]) > 0) })).filter((s) => s.rows.length > 0)
    : [];
  const entries = totals ? num(totals.entry_count) : 0;
  const twoColumns = width >= 700; // iPad / landscape

  return (
    <Screen refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}>
      <Title right={<SettingsButton />}>Dashboard</Title>
      <PlanCard plan={user?.personal_plan} compact />
      <DocumentsLink />
      {fromCache && totals ? <Banner tone="info">Offline. Showing the totals saved on this phone.</Banner> : null}

      <Card>
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: c.text }]}>Totals</Text>
            <Text style={[styles.small, { color: c.muted }]}>
              {entries} {entries === 1 ? 'entry' : 'entries'} · all schools
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={[styles.caps, { color: c.muted }]}>Total Flight Time</Text>
            <Text style={[styles.hero, { color: c.accent }]}>
              {totals ? num(totals.total_hours).toFixed(1) : '--'}
              <Text style={[styles.unit, { color: c.muted }]}> hrs</Text>
            </Text>
          </View>
        </View>

        {!totals ? <Body muted>Totals will appear once you are online.</Body> : null}
        {totals && sections.length === 0 ? <Body muted>No flights logged yet.</Body> : null}

        <View style={[styles.grid, twoColumns ? { flexDirection: 'row', flexWrap: 'wrap' } : null]}>
          {sections.map((s) => (
            <View key={s.title} style={[styles.section, twoColumns ? { width: '47%' } : null]}>
              <Text style={[styles.caps, { color: c.muted, marginBottom: 6 }]}>{s.title}</Text>
              {s.rows.map(([key, label, isHours], i) => (
                <View
                  key={key}
                  style={[styles.row, { borderBottomColor: c.border }, i === 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border } : null]}>
                  <Text style={[styles.label, { color: c.muted }]} numberOfLines={1}>
                    {label}
                  </Text>
                  <Text style={[styles.value, { color: c.text }]}>
                    {isHours ? `${num(totals?.[key]).toFixed(1)} hrs` : String(Math.round(num(totals?.[key])))}
                  </Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      </Card>
    </Screen>
  );
}

const mono = { fontFamily: 'Menlo', fontVariant: ['tabular-nums'] as const };

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 12 },
  cardTitle: { fontSize: 17, fontWeight: '700' },
  small: { fontSize: 12, marginTop: 2 },
  caps: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' },
  hero: { fontSize: 30, fontWeight: '800', ...mono },
  unit: { fontSize: 14, fontWeight: '400' },
  grid: { gap: 20, columnGap: 24 },
  section: { gap: 0 },
  // Full-width rows with thin lines between them, like the map's detail panels.
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: 12,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  label: { fontSize: 15, flexShrink: 1 },
  value: { fontSize: 15, fontWeight: '600', ...mono },
});
