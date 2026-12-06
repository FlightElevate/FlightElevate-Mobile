// Briefing LEGS page (Part 91 / 135): the plan as the cockpit FMS / G5000 shows it, to check the box
// against line by line. Tap a row to tick it as checked against the FMS. Rows come from fmsLegs.ts.
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { buildLegs, hhmm, type LegsRow } from './fmsLegs';
import type { FlightPlanState } from './flightPlan';
import { fuelInputsOf, fuelLog, fuelSummary } from './fuel';
import LimitMark from './LimitMark';
import { COLORS, Empty, Note } from './PlannerBits';
import type { ProcLimit } from './procedures';
import type { Perf, Profile } from './profile';

const deg = (d: number | null) => (d == null ? '' : `${String(d).padStart(3, '0')}°`);
const ft = (a: number | null) => (a == null ? '–' : a >= 18000 ? `FL${Math.round(a / 100)}` : Math.round(a).toLocaleString('en-US'));

export default function LegsPage({
  plan,
  legsMc,
  profile,
  perf,
  change,
}: {
  plan: FlightPlanState;
  legsMc: (number | null | undefined)[];
  profile: Profile | null;
  perf: Perf;
  change: (patch: Partial<FlightPlanState>) => void;
}) {
  const inputs = useMemo(() => fuelInputsOf(plan.fuel), [plan.fuel]);
  const { rows, footer } = useMemo(() => {
    const wps = plan.waypoints;
    const summary = fuelSummary(profile, inputs, perf.cruiseGph);
    const fuel = profile ? fuelLog(profile, { names: wps.map((w) => w.ident), fobGal: inputs.fobGal, taxiGal: summary.taxi }) : [];
    return buildLegs({
      points: wps,
      missed: plan.approach?.missed ?? [],
      legsMc,
      profile,
      fuel,
      speeds: { climbTas: perf.climbTas, cruiseTas: perf.tas, descentTas: perf.descentTas },
      names: plan.approach ? { '@APP': plan.approach.name } : {},
      dest: plan.approach?.airport ?? null,
    });
  }, [plan.waypoints, plan.approach, legsMc, profile, inputs, perf]);

  const checked = useMemo(() => new Set(plan.legChecks ?? []), [plan.legChecks]);
  const checkable = rows.filter((r) => r.kind !== 'header');
  const done = checkable.filter((r) => checked.has(r.key)).length;
  const toggle = (key: string) => {
    const next = new Set(checked);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    change({ legChecks: [...next] });
  };
  const fuelText = (g: number | null) => (g == null ? '–' : inputs.unit === 'lb' ? `${Math.round(g * inputs.lbPerGal).toLocaleString('en-US')} lb` : `${g.toFixed(1)}`);

  if (plan.waypoints.length < 2) return <Empty>Add a departure and a destination to see the legs.</Empty>;

  return (
    <View>
      <View style={s.top}>
        <Text style={s.topText}>
          Checked {done} of {checkable.length} against the FMS
        </Text>
        {done > 0 ? (
          <Pressable onPress={() => change({ legChecks: [] })} hitSlop={8} accessibilityRole="button">
            <Text style={s.clear}>Clear</Text>
          </Pressable>
        ) : null}
      </View>
      <View style={s.screen}>
        <View style={s.colHead}>
          <Text style={[s.colText, { flex: 1 }]}>WAYPOINT</Text>
          <Text style={[s.colText, s.right, { width: W.crs }]}>CRS/DIST</Text>
          <Text style={[s.colText, s.right, { width: W.lim }]}>RESTR</Text>
          <Text style={[s.colText, s.right, { width: W.alt }]}>ALT/SPD</Text>
          <Text style={[s.colText, s.right, { width: W.time }]}>TIME/FOB</Text>
        </View>
        {rows.map((r, i) => (
          <LegRow key={r.kind === 'header' ? `h${i}` : r.key} row={r} on={r.kind !== 'header' && checked.has(r.key)} onPress={r.kind === 'header' ? undefined : () => toggle(r.key)} fuelText={fuelText} />
        ))}
        {footer ? (
          <View style={s.footer}>
            <Text style={s.footLabel}>DEST</Text>
            <Text style={[s.footVal, { flex: 1 }]}>{footer.dest}</Text>
            <Text style={s.footLabel}>TIME</Text>
            <Text style={s.footVal}>{hhmm(footer.minutes)}</Text>
            <Text style={s.footLabel}>DIST</Text>
            <Text style={s.footVal}>{Math.round(footer.dist)}</Text>
            <Text style={s.footLabel}>EFOB</Text>
            <Text style={s.footVal}>{fuelText(footer.fuelGal)}</Text>
          </View>
        ) : null}
      </View>
      <Note>
        Course magnetic, distance NM, speed IAS, time from takeoff (h+mm), fuel on board {inputs.unit === 'lb' ? 'lb' : 'gal'}. Tap a row once it matches the FMS. {profile ? '' : 'Set a cruise altitude for planned altitude, speed, time and fuel. '}Planning reference only: the
        charts and the FMS database are what you fly.
      </Note>
    </View>
  );
}

function LegRow({ row, on, onPress, fuelText }: { row: LegsRow; on: boolean; onPress?: () => void; fuelText: (g: number | null) => string }) {
  if (row.kind === 'header') return <Text style={s.section}>{row.text.toUpperCase()}</Text>;
  const tick = <Text style={[s.tick, on && s.tickOn]}>{on ? '✓' : ''}</Text>;

  if (row.kind === 'hold') {
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [s.row, pressed && s.pressed]} accessibilityRole="button">
        {tick}
        <Text style={[s.hold, { flex: 1 }]}>{row.text}</Text>
        {row.altFt != null ? <Text style={[s.sub, s.right]}>{ft(row.altFt)} ft</Text> : null}
      </Pressable>
    );
  }

  if (row.kind === 'pseudo') {
    return (
      <Pressable onPress={onPress} style={({ pressed }) => [s.row, pressed && s.pressed]} accessibilityRole="button">
        {tick}
        <View style={{ flex: 1 }}>
          <Text style={[s.ident, s.pseudo]}>{row.ident}</Text>
          <Text style={s.sub}>{row.text}</Text>
        </View>
        <Text style={[s.val, s.right, { width: W.crs }]}>{row.course != null ? `${row.heading ? 'H' : ''}${deg(row.course)}` : ''}</Text>
        <View style={{ width: W.lim }} />
        <Text style={[s.val, s.right, { width: W.alt }]}>{row.altFt != null ? ft(row.altFt) : ''}</Text>
        <View style={{ width: W.time }}>
          <Text style={[s.val, s.right]}>{row.minutes != null ? hhmm(row.minutes) : ''}</Text>
          <Text style={[s.sub, s.right]}>{row.fuelGal != null ? fuelText(row.fuelGal) : ''}</Text>
        </View>
      </Pressable>
    );
  }

  const bad = row.restrictionOk === false;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.row, pressed && s.pressed]} accessibilityRole="button" accessibilityLabel={`${row.ident}${row.restriction ? `, ${row.restriction}` : ''}`}>
      {tick}
      <View style={{ flex: 1 }}>
        <Text style={s.ident} numberOfLines={1}>
          {row.ident}
          {row.role ? <Text style={s.role}>{`  ${row.role}`}</Text> : null}
          {row.arc ? <Text style={s.role}>{`  RF ${row.arc}`}</Text> : null}
        </Text>
        <Text style={s.sub} numberOfLines={1}>
          {[row.via, row.what !== 'FIX' ? row.what : '', row.freq || ''].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <View style={{ width: W.crs }}>
        <Text style={[s.val, s.right]}>{deg(row.course)}</Text>
        <Text style={[s.sub, s.right]}>{row.dist != null ? `${row.dist} NM` : ''}</Text>
      </View>
      <View style={{ width: W.lim, alignItems: 'flex-end' }}>
        {row.lim ? <LimitMark lim={row.lim as ProcLimit} size={12} color={bad ? COLORS.red : COLORS.ink} /> : null}
        {bad && row.restrictionNote ? (
          <Text style={[s.sub, s.right, { color: COLORS.red }]} numberOfLines={2}>
            {row.restrictionNote}
          </Text>
        ) : null}
      </View>
      <View style={{ width: W.alt }}>
        <Text style={[s.val, s.right, bad && { color: COLORS.red }]}>{ft(row.altFt)}</Text>
        <Text style={[s.sub, s.right]}>{row.iasKt != null ? `${row.iasKt} kt` : ''}</Text>
      </View>
      <View style={{ width: W.time }}>
        <Text style={[s.val, s.right]}>{row.minutes != null ? hhmm(row.minutes) : ''}</Text>
        <Text style={[s.sub, s.right]}>{row.fuelGal != null ? fuelText(row.fuelGal) : ''}</Text>
      </View>
    </Pressable>
  );
}

/** Column widths: the waypoint column takes the rest. */
const W = { crs: 60, lim: 84, alt: 64, time: 58 };
const mono = { fontVariant: ['tabular-nums'] as 'tabular-nums'[] };
const s = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: 12, marginTop: 10 },
  topText: { fontSize: 13, color: COLORS.muted, fontWeight: '600' },
  clear: { fontSize: 13, color: COLORS.blue, fontWeight: '600' },
  screen: { marginHorizontal: 12, marginTop: 8, borderRadius: 12, backgroundColor: '#fff', borderWidth: StyleSheet.hairlineWidth, borderColor: COLORS.rule, overflow: 'hidden' },
  colHead: { flexDirection: 'row', paddingLeft: 34, paddingRight: 10, paddingVertical: 6, backgroundColor: COLORS.box },
  colText: { fontSize: 10, fontWeight: '700', color: COLORS.faint, letterSpacing: 0.5 },
  section: { paddingHorizontal: 10, paddingTop: 10, paddingBottom: 4, fontSize: 11, fontWeight: '800', color: COLORS.sky, letterSpacing: 0.6, backgroundColor: '#f6f8fb', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.rule },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 7, paddingRight: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.line },
  pressed: { backgroundColor: '#f2f6fb' },
  tick: { width: 22, height: 22, marginHorizontal: 6, borderRadius: 6, borderWidth: 1.5, borderColor: COLORS.rule, textAlign: 'center', lineHeight: 20, fontSize: 14, fontWeight: '800', color: '#fff', overflow: 'hidden' },
  tickOn: { backgroundColor: COLORS.green, borderColor: COLORS.green },
  ident: { fontSize: 16, fontWeight: '700', color: COLORS.ink, ...mono },
  pseudo: { color: COLORS.sky },
  role: { fontSize: 11, fontWeight: '800', color: '#86168a' },
  hold: { fontSize: 13, fontWeight: '600', color: '#86168a' },
  sub: { fontSize: 11, color: COLORS.faint, ...mono },
  val: { fontSize: 14, color: COLORS.ink, ...mono },
  right: { textAlign: 'right' },
  footer: { flexDirection: 'row', alignItems: 'baseline', gap: 6, paddingHorizontal: 12, paddingVertical: 9, backgroundColor: COLORS.box, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.rule },
  footLabel: { fontSize: 10, fontWeight: '700', color: COLORS.faint, letterSpacing: 0.5 },
  footVal: { fontSize: 15, fontWeight: '700', color: COLORS.ink, marginRight: 8, ...mono },
});
