import { memo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { courseText, timeText } from '../aviation/navMath';
import type { FlightPlanState } from './flightPlan';
import type { PlanModel } from './planModel';
import ProfileChart from './ProfileChart';
import type { DrawerTab } from './RouteStrip';

type Props = {
  plan: FlightPlanState;
  model: PlanModel;
  tab: Exclude<DrawerTab, null>;
  onTab: (tab: DrawerTab) => void;
  onChange: (next: FlightPlanState) => void;
};

const MAGENTA = '#a0169f';
const dash = '–';
const deg = (v: number | null | undefined) => (v == null ? dash : `${String(Math.round(v) % 360).padStart(3, '0')}°`);

/**
 * Bottom panel under the map (landscape iPad): the 2D profile or the nav log, so the route and
 * the map stay visible between the strip at the top and this panel.
 */
export default memo(function RouteDrawer({ plan, model, tab, onTab, onChange }: Props) {
  const { result, profile, terrain } = model;
  return (
    <View style={styles.panel}>
      <View style={styles.head}>
        {(['profile', 'navlog'] as const).map((t) => (
          <Pressable key={t} onPress={() => onTab(t)} style={[styles.tab, tab === t && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === t }}>
            <Text style={[styles.tabText, tab === t && styles.tabTextOn]}>{t === 'profile' ? 'Profile' : 'Nav log'}</Text>
          </Pressable>
        ))}
        <View style={styles.flex} />
        {profile ? (
          <Text style={styles.headNote}>
            Climb {timeText(profile.phases.climb.minutes)} · cruise {timeText(profile.phases.cruise.minutes)} · descent {timeText(profile.phases.descent.minutes)}
            {profile.withWind ? ' · forecast winds' : ''}
          </Text>
        ) : null}
        <Pressable onPress={() => onTab(null)} hitSlop={10} style={styles.hide} accessibilityRole="button" accessibilityLabel="Hide panel">
          <Text style={styles.hideText}>Hide</Text>
        </Pressable>
      </View>

      {tab === 'profile' ? (
        <ProfileChart waypoints={plan.waypoints} terrain={terrain} profile={profile} cruiseAltFt={plan.cruiseAltFt} />
      ) : result.legs.length === 0 ? (
        <Text style={styles.empty}>Add a departure and a destination to see the nav log.</Text>
      ) : (
        <ScrollView style={styles.flex}>
          <Row header cells={['Leg', 'TC', 'TH', 'Alt', 'Wind', 'GS', 'Dist', 'ETE', 'Fuel', 'Remaining']} />
          {result.legs.map((l, i) => {
            const rest = result.legs.slice(i).reduce((s, x) => s + x.dist, 0);
            return (
              <Row
                key={i}
                state={l.state}
                onPress={() => onChange({ ...plan, activeLeg: i })}
                cells={[
                  `${l.from} → ${l.to}`,
                  courseText(l.tc),
                  deg(l.th),
                  l.altFt != null ? l.altFt.toLocaleString('en-US') : dash,
                  l.wind ? `${deg(l.wind.dir)}/${Math.round(l.wind.speed)}` : dash,
                  l.gs != null ? String(Math.round(l.gs)) : dash,
                  l.dist.toFixed(1),
                  l.minutes != null ? timeText(l.minutes) : dash,
                  l.fuel != null ? l.fuel.toFixed(1) : dash,
                  `${rest.toFixed(0)} nm`,
                ]}
              />
            );
          })}
          <Row
            total
            cells={['Total', '', '', '', '', '', result.totals.dist.toFixed(1), result.totals.minutes != null ? timeText(result.totals.minutes) : dash, result.totals.fuel != null ? result.totals.fuel.toFixed(1) : dash, '']}
          />
          <Text style={styles.foot}>Leg by leg at cruise altitude (no climb or descent); true courses. Tap a leg to make it the active one.</Text>
        </ScrollView>
      )}
    </View>
  );
});

const FLEX = [2.4, 0.8, 0.8, 1, 1.1, 0.7, 0.8, 0.9, 0.8, 1.1];

function Row({ cells, header, total, state, onPress }: { cells: string[]; header?: boolean; total?: boolean; state?: 'past' | 'active' | 'next'; onPress?: () => void }) {
  const color = state === 'active' ? MAGENTA : state === 'past' ? '#9aa3b2' : '#1a1f26';
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={[styles.row, header && styles.rowHead, state === 'active' && styles.rowActive, total && styles.rowTotal]}>
      {cells.map((c, i) => (
        <Text key={i} numberOfLines={1} style={[styles.cell, { flex: FLEX[i], textAlign: i === 0 ? 'left' : 'right' }, header && styles.cellHead, (total || state === 'active') && styles.bold, !header && { color }]}>
          {c}
        </Text>
      ))}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  panel: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.97)',
    borderRadius: 14,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: -2 },
    elevation: 6,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#e3e7ee' },
  tab: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  tabOn: { backgroundColor: '#1a1f26' },
  tabText: { fontSize: 14, fontWeight: '600', color: '#1a1f26' },
  tabTextOn: { color: '#fff' },
  headNote: { fontSize: 12, color: '#7a8392', marginRight: 8 },
  hide: { paddingHorizontal: 10, paddingVertical: 6 },
  hideText: { fontSize: 14, fontWeight: '600', color: '#1976d2' },
  empty: { margin: 16, fontSize: 14, color: '#7a8392' },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#eef1f5', gap: 6 },
  rowHead: { backgroundColor: '#f6f8fb', paddingVertical: 5 },
  rowActive: { backgroundColor: '#fbf0fb' },
  rowTotal: { backgroundColor: '#f6f8fb' },
  cell: { fontSize: 14, color: '#1a1f26', fontVariant: ['tabular-nums'] },
  cellHead: { fontSize: 11, fontWeight: '700', color: '#7a8392', textTransform: 'uppercase', letterSpacing: 0.4 },
  bold: { fontWeight: '700' },
  foot: { fontSize: 11, color: '#9aa3b2', paddingHorizontal: 14, paddingVertical: 8 },
});
