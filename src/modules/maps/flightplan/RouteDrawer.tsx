import { memo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { courseText, timeText } from '../aviation/navMath';
import type { FlightPlanState } from './flightPlan';
import type { PlanModel } from './planModel';
import LimitMark from './LimitMark';
import ProcedureBriefing from './ProcedureBriefing';
import SpeedBriefing from './SpeedBriefing';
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
  // Columns that fit the panel's width (narrow when the planner is open beside it).
  const [w, setW] = useState(0);
  const cols = COLS.filter((c) => c.min <= (w || 9999));
  const flex = cols.map((c) => c.flex);
  return (
    <View style={styles.panel}>
      <View style={styles.head}>
        {(['profile', 'navlog'] as const).map((t) => (
          <Pressable key={t} onPress={() => onTab(t)} style={[styles.tab, tab === t && styles.tabOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === t }}>
            <Text style={[styles.tabText, tab === t && styles.tabTextOn]}>{t === 'profile' ? 'Profile' : 'Nav log'}</Text>
          </Pressable>
        ))}
        {/* The summary takes what room is left and is cut short, so Close always stays in view. */}
        {profile ? (
          <Text style={styles.headNote} numberOfLines={1}>
            Climb {timeText(profile.phases.climb.minutes)} · cruise {timeText(profile.phases.cruise.minutes)} · descent {timeText(profile.phases.descent.minutes)}
            {profile.withWind ? ' · forecast winds' : ''}
          </Text>
        ) : (
          <View style={styles.flex} />
        )}
        <Pressable onPress={() => onTab(null)} hitSlop={10} style={styles.hide} accessibilityRole="button" accessibilityLabel="Close panel">
          <Text style={styles.hideText}>✕ Close</Text>
        </Pressable>
      </View>

      {tab === 'profile' ? (
        <ProfileChart waypoints={plan.waypoints} terrain={terrain} profile={profile} cruiseAltFt={plan.cruiseAltFt} />
      ) : result.legs.length === 0 ? (
        <Text style={styles.empty}>Add a departure and a destination to see the nav log.</Text>
      ) : (
        <ScrollView style={styles.flex} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
          <Row header flex={flex} cells={cols.map((c) => c.label)} />
          {result.legs.map((l, i) => {
            const rest = result.legs.slice(i).reduce((s, x) => s + x.dist, 0);
            // Planned altitude at the end of the leg (follows SID / STAR limits), else the leg's altitude.
            const planned = profile?.pointAlt[i + 1] ?? l.altFt;
            const cell: Record<ColKey, ReactNode> = {
              leg: `${l.from} → ${l.to}`,
              tc: courseText(l.tc),
              th: deg(l.th),
              alt: planned != null ? Math.round(planned).toLocaleString('en-US') : dash,
              limit: (
                <View key="lim" style={styles.limCell}>
                  <LimitMark lim={plan.waypoints[i + 1]?.lim} size={12} row color={l.state === 'past' ? '#9aa3b2' : '#1a1f26'} />
                </View>
              ),
              wind: l.wind ? `${deg(l.wind.dir)}/${Math.round(l.wind.speed)}` : dash,
              gs: l.gs != null ? String(Math.round(l.gs)) : dash,
              dist: l.dist.toFixed(1),
              ete: l.minutes != null ? timeText(l.minutes) : dash,
              fuel: l.fuel != null ? l.fuel.toFixed(1) : dash,
              rest: `${rest.toFixed(0)} nm`,
            };
            return <Row key={i} state={l.state} flex={flex} onPress={() => onChange({ ...plan, activeLeg: i })} cells={cols.map((c) => cell[c.key])} />;
          })}
          <Row
            total
            flex={flex}
            cells={cols.map((c) =>
              c.key === 'leg'
                ? 'Total'
                : c.key === 'dist'
                  ? result.totals.dist.toFixed(0)
                  : c.key === 'ete'
                    ? result.totals.minutes != null
                      ? timeText(result.totals.minutes)
                      : dash
                    : c.key === 'fuel'
                      ? result.totals.fuel != null
                        ? result.totals.fuel.toFixed(1)
                        : dash
                      : '',
            )}
          />
          <Text style={styles.foot}>
            Alt is the planned altitude at the end of the leg{profile ? ', following SID / STAR limits' : ''}. GS, ETE and fuel leg by leg at cruise altitude; true courses. Tap a leg to make it the active one.
          </Text>
          <ProcedureBriefing waypoints={plan.waypoints} profile={profile} compact />
          <SpeedBriefing waypoints={plan.waypoints} profile={profile} perf={model.perf} compact />
        </ScrollView>
      )}
    </View>
  );
});

type ColKey = 'leg' | 'tc' | 'th' | 'alt' | 'limit' | 'wind' | 'gs' | 'dist' | 'ete' | 'fuel' | 'rest';
/** Nav log columns; `min` is the panel width (pt) from which a column shows. */
const COLS: { key: ColKey; label: string; flex: number; min: number }[] = [
  { key: 'leg', label: 'Leg', flex: 2.4, min: 0 },
  { key: 'tc', label: 'TC', flex: 0.8, min: 560 },
  { key: 'th', label: 'TH', flex: 0.8, min: 820 },
  { key: 'alt', label: 'Alt', flex: 1, min: 0 },
  { key: 'limit', label: 'Limit', flex: 1.5, min: 0 },
  { key: 'wind', label: 'Wind', flex: 1.1, min: 820 },
  { key: 'gs', label: 'GS', flex: 0.7, min: 560 },
  { key: 'dist', label: 'Dist', flex: 0.8, min: 0 },
  { key: 'ete', label: 'ETE', flex: 0.9, min: 0 },
  { key: 'fuel', label: 'Fuel', flex: 0.8, min: 680 },
  { key: 'rest', label: 'Remaining', flex: 1.1, min: 820 },
];

function Row({ cells, flex, header, total, state, onPress }: { cells: ReactNode[]; flex: number[]; header?: boolean; total?: boolean; state?: 'past' | 'active' | 'next'; onPress?: () => void }) {
  const color = state === 'active' ? MAGENTA : state === 'past' ? '#9aa3b2' : '#1a1f26';
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={[styles.row, header && styles.rowHead, state === 'active' && styles.rowActive, total && styles.rowTotal]}>
      {cells.map((c, i) =>
        typeof c === 'string' ? (
          <Text key={i} numberOfLines={1} style={[styles.cell, { flex: flex[i], textAlign: i === 0 ? 'left' : 'right' }, header && styles.cellHead, (total || state === 'active') && styles.bold, !header && { color }]}>
            {c}
          </Text>
        ) : (
          <View key={i} style={{ flex: flex[i] }}>
            {c}
          </View>
        ),
      )}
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
  headNote: { flex: 1, minWidth: 0, fontSize: 12, color: '#7a8392', marginRight: 4, textAlign: 'right' },
  hide: { flexShrink: 0, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: '#eef1f6' },
  hideText: { fontSize: 14, fontWeight: '600', color: '#1976d2' },
  empty: { margin: 16, fontSize: 14, color: '#7a8392' },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#eef1f5', gap: 6 },
  rowHead: { backgroundColor: '#f6f8fb', paddingVertical: 5 },
  rowActive: { backgroundColor: '#fbf0fb' },
  rowTotal: { backgroundColor: '#f6f8fb' },
  cell: { fontSize: 14, color: '#1a1f26', fontVariant: ['tabular-nums'] },
  cellHead: { fontSize: 11, fontWeight: '700', color: '#7a8392', textTransform: 'uppercase', letterSpacing: 0.4 },
  bold: { fontWeight: '700' },
  limCell: { alignItems: 'flex-end' },
  foot: { fontSize: 11, color: '#9aa3b2', paddingHorizontal: 14, paddingVertical: 8 },
});
