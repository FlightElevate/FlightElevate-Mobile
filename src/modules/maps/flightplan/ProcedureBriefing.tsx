// Briefing list of the SID / STAR / approach limits along the route: each fix with its charted
// altitude and speed limit (drawn as on the chart), the altitude the plan has there, and whether
// the plan meets it. Planning reference only.
import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { Waypoint } from './flightPlan';
import LimitMark from './LimitMark';
import type { Profile } from './profile';

const ink = '#1a1f26';
const muted = '#7a8392';
const amber = '#b26a00';
const green = '#2e7d32';
const fmt = (ft: number) => Math.round(ft).toLocaleString('en-US');

export default memo(function ProcedureBriefing({ waypoints, profile, compact = false }: { waypoints: readonly Waypoint[]; profile: Profile | null; compact?: boolean }) {
  const rows = waypoints.map((w, i) => ({ w, i })).filter(({ w }) => w.lim && (w.lim.altLo != null || w.lim.altHi != null || w.lim.spd));
  if (!rows.length) return null;
  const checks = new Map((profile?.limits ?? []).map((c) => [c.index, c]));
  const bad = (profile?.limits ?? []).filter((c) => !c.ok).length;
  const oldSpeed = rows.some(({ w }) => w.lim?.spd && !w.lim.spdType);
  return (
    <View style={[s.box, compact && s.boxCompact]}>
      <Text style={s.title}>
        Procedure limits{profile ? (bad ? ` · ${bad} to check` : ' · plan meets all') : ''}
      </Text>
      <Text style={s.key}>Altitude: bar above = at or below · bar below = at or above · both = at. Speed: MAX = at or below · MIN = at or above.</Text>
      {rows.map(({ w, i }) => {
        const c = checks.get(i);
        const src = w.proc === '@APP' ? 'Approach' : w.name;
        return (
          <View key={`${w.ident}-${i}`} style={s.row}>
            <View style={s.fix}>
              <Text style={s.ident}>{w.ident}</Text>
              <Text style={s.src} numberOfLines={1}>
                {src}
              </Text>
            </View>
            <View style={s.mark}>
              <LimitMark lim={w.lim} row size={13} />
            </View>
            <View style={s.plan}>
              {c ? (
                <>
                  <Text style={[s.planText, { color: c.ok ? green : amber }]}>
                    {c.ok ? '✓ ' : '⚠ '}
                    {fmt(c.altFt)} ft
                  </Text>
                  {c.note ? <Text style={s.note}>{c.note}</Text> : null}
                </>
              ) : (
                <Text style={s.note}>Set a cruise altitude to check</Text>
              )}
            </View>
          </View>
        );
      })}
      {oldSpeed ? <Text style={s.foot}>Some speeds may be MAX or MIN: this procedure file does not say yet. Check the chart.</Text> : null}
      <Text style={s.foot}>Planned altitudes from the climb and descent rates in Aircraft. Fly the current published chart and ATC.</Text>
    </View>
  );
});

const s = StyleSheet.create({
  box: { marginTop: 10, borderRadius: 10, borderWidth: StyleSheet.hairlineWidth, borderColor: '#e3e7ee', backgroundColor: '#fff', paddingVertical: 6 },
  boxCompact: { marginTop: 0, borderWidth: 0, borderRadius: 0 },
  title: { fontSize: 13, fontWeight: '700', color: ink, paddingHorizontal: 12, paddingTop: 4 },
  key: { fontSize: 11, color: muted, paddingHorizontal: 12, paddingBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#eef1f5', gap: 8 },
  fix: { flex: 1.1, minWidth: 0 },
  ident: { fontSize: 14, fontWeight: '700', color: ink },
  src: { fontSize: 11, color: muted },
  mark: { flex: 1.2 },
  plan: { flex: 1.5, alignItems: 'flex-end' },
  planText: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  note: { fontSize: 11, color: muted, textAlign: 'right' },
  foot: { fontSize: 11, color: muted, paddingHorizontal: 12, paddingTop: 6 },
});
