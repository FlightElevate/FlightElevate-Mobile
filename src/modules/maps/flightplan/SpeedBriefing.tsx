// Briefing card for the US speed limits (14 CFR 91.117) against the planned profile: warnings
// with the speed to plan instead, or a tick when the plan is within them. Uses the airport info
// file (region, tower frequency) for the departure and destination. Planning reference only.
import { memo, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { loadAirportInfo, withOfficialFrequencies } from '../aviation/airportInfo';
import type { Waypoint } from './flightPlan';
import type { Perf, Profile } from './profile';
import { speedRules, type SpeedAirport } from './speedRules';

const ink = '#1a1f26';
const muted = '#7a8392';
const amber = '#b26a00';
const green = '#2e7d32';

/** Region and tower of an airport waypoint, from the airport info file (null while loading or not an airport). */
export function useSpeedAirport(w: Waypoint | null | undefined): SpeedAirport | null {
  const ident = w?.type === 'airport' ? w.ident : null;
  const [state, setState] = useState<{ ident: string; a: SpeedAirport } | null>(null);
  useEffect(() => {
    if (!ident) return;
    let live = true;
    loadAirportInfo(ident)
      .then((info) => withOfficialFrequencies(ident, info))
      .catch(() => null)
      .then((info) => {
        if (!live) return;
        const towered = Boolean(info?.frequencies?.some((f) => /^(TWR|TOWER|CTAF\/TWR)$/i.test(f.type) || /\bTOWER\b|\bTWR\b/i.test(f.description || '')));
        setState({ ident, a: { ident, elevation: info?.elevation ?? w?.elevation ?? null, region: info?.region ?? null, towered } });
      });
    return () => {
      live = false;
    };
  }, [ident]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ident) return null;
  return state?.ident === ident ? state.a : { ident, elevation: w?.elevation ?? null, region: null, towered: false };
}

export function useSpeedNotes(waypoints: readonly Waypoint[], profile: Profile | null, perf: Perf) {
  const dep = useSpeedAirport(waypoints[0]);
  const arr = useSpeedAirport(waypoints.length > 1 ? waypoints[waypoints.length - 1] : null);
  return useMemo(() => speedRules({ profile, perf, dep, arr }), [profile, perf, dep, arr]);
}

export default memo(function SpeedBriefing({ waypoints, profile, perf, compact = false }: { waypoints: readonly Waypoint[]; profile: Profile | null; perf: Perf; compact?: boolean }) {
  const notes = useSpeedNotes(waypoints, profile, perf);
  if (!notes.length) return null;
  const warns = notes.filter((n) => n.level === 'warn').length;
  return (
    <View style={[s.box, compact && s.boxCompact]}>
      <Text style={s.title}>Speed limits (US){warns ? ` · ${warns} to check` : ''}</Text>
      {notes.map((n, i) => (
        <View key={i} style={s.row}>
          <Text style={[s.icon, { color: n.level === 'warn' ? amber : n.level === 'ok' ? green : muted }]}>{n.level === 'warn' ? '⚠' : n.level === 'ok' ? '✓' : 'ⓘ'}</Text>
          <Text style={[s.text, n.level === 'tip' && s.tip]}>{n.text}</Text>
        </View>
      ))}
    </View>
  );
});

const s = StyleSheet.create({
  box: { marginTop: 10, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: '#e3e7ee', backgroundColor: '#fff', paddingVertical: 6 },
  boxCompact: { marginTop: 0, borderWidth: 0, borderRadius: 0, borderTopWidth: StyleSheet.hairlineWidth },
  title: { fontSize: 13, fontWeight: '700', color: ink, paddingHorizontal: 12, paddingTop: 4, paddingBottom: 2 },
  row: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingVertical: 4 },
  icon: { fontSize: 13, fontWeight: '700', width: 16 },
  text: { flex: 1, fontSize: 13, color: ink, lineHeight: 18 },
  tip: { fontSize: 11, color: muted, lineHeight: 15 },
});
