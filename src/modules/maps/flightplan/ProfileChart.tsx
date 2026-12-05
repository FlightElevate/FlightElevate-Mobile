import { memo, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';

import type { Waypoint } from './flightPlan';
import type { Profile } from './profile';
import type { TerrainProfile } from './terrain';

const COL = {
  ground: '#c8b48c',
  amber: '#f0a43a',
  red: '#e0473c',
  route: '#a0169f',
  grid: '#e6e9ef',
  ink: '#1a1f26',
  faint: '#7a8392',
  sky: '#f4f8fd',
};
/** Clearance below the planned altitude that turns the ground amber / red, ft. */
const AMBER_FT = 1000;
const RED_FT = 500;
const PAD = { left: 52, right: 14, top: 26, bottom: 30 };
const MAX_SEGMENTS = 160;
/** Near the airports the planned altitude meets the ground by design: no clearance colour there, nm. */
const AIRPORT_NM = 3;

type Props = {
  waypoints: readonly Waypoint[];
  terrain: TerrainProfile | null | undefined;
  profile: Profile | null;
  cruiseAltFt: number | null;
};

const niceStep = (range: number) => {
  const raw = range / 4;
  const pow = 10 ** Math.floor(Math.log10(Math.max(1, raw)));
  return [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw;
};
const fmt = (ft: number) => Math.round(ft).toLocaleString('en-US');

/** Planned altitude at a distance along the route, from the flown profile. */
function altAt(profile: Profile | null, d: number): number | null {
  const t = profile?.track;
  if (!t?.length) return null;
  if (d <= t[0].dist) return t[0].alt;
  for (let i = 1; i < t.length; i++) {
    if (d <= t[i].dist) {
      const a = t[i - 1];
      const b = t[i];
      const f = b.dist > a.dist ? (d - a.dist) / (b.dist - a.dist) : 0;
      return a.alt + (b.alt - a.alt) * f;
    }
  }
  return t[t.length - 1].alt;
}

/**
 * Side view of the flight: the ground under the route (shaded where it comes within 1,000 / 500 ft
 * of the planned altitude), the climb / cruise / descent line, waypoints, TOC and TOD. Plain Views
 * (no SVG dependency); sized to its container.
 */
export default memo(function ProfileChart({ waypoints, terrain, profile, cruiseAltFt }: Props) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (Math.abs(width - size.w) > 1 || Math.abs(height - size.h) > 1) setSize({ w: width, h: height });
  };

  const chart = useMemo(() => {
    const total = terrain?.total ?? profile?.totals.dist ?? 0;
    const W = size.w - PAD.left - PAD.right;
    const H = size.h - PAD.top - PAD.bottom;
    if (!(total > 0) || W <= 10 || H <= 10) return null;
    const ground = terrain ? terrain.ft.map((v) => v ?? 0) : [];
    const maxGround = ground.length ? Math.max(...ground) : 0;
    const top = Math.max(maxGround, profile?.topAltFt ?? cruiseAltFt ?? 0, 1000);
    const step = niceStep(top * 1.15);
    const yMax = Math.ceil((top * 1.12) / step) * step;
    const x = (d: number) => PAD.left + (d / total) * W;
    const y = (ft: number) => PAD.top + H - (Math.max(0, ft) / yMax) * H;

    // Ground columns, coloured by clearance below the planned altitude.
    let minClear: { ft: number; dist: number } | null = null;
    let highest = { ft: 0, dist: 0 };
    const bars = (terrain?.dist ?? []).map((d, i) => {
      const g = ground[i];
      if (g > highest.ft) highest = { ft: g, dist: d };
      const planned = altAt(profile, d);
      const nearAirport = d < AIRPORT_NM || d > total - AIRPORT_NM;
      const clear = planned != null && !nearAirport ? planned - g : null;
      if (clear != null && (!minClear || clear < minClear.ft)) minClear = { ft: clear, dist: d };
      const next = terrain!.dist[i + 1] ?? total;
      const color = clear == null ? COL.ground : clear < RED_FT ? COL.red : clear < AMBER_FT ? COL.amber : COL.ground;
      return { left: x(d), width: Math.max(1, x(next) - x(d) + 0.6), top: y(g), color };
    });

    // The planned altitude as line segments (rotated thin Views).
    const track = profile?.track ?? [];
    const every = Math.max(1, Math.ceil(track.length / MAX_SEGMENTS));
    const pts = track.filter((_, i) => i % every === 0 || i === track.length - 1).map((p) => ({ x: x(p.dist), y: y(p.alt) }));
    const segs = pts.slice(1).map((b, i) => {
      const a = pts[i];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      return { left: (a.x + b.x) / 2 - len / 2, top: (a.y + b.y) / 2 - 1.5, width: len, angle: Math.atan2(b.y - a.y, b.x - a.x) };
    });

    const ticks: number[] = [];
    for (let v = 0; v <= yMax + 1; v += step) ticks.push(v);
    const pointDist = terrain?.pointDist ?? profile?.pointDist ?? [];
    const marks = waypoints.map((w, i) => ({ ident: w.ident, x: x(pointDist[i] ?? 0), alt: altAt(profile, pointDist[i] ?? 0), label: true }));
    // Charted limits at their fixes: a bar with a tick down at a ceiling (stay under), a tick up at
    // a floor (stay over); amber when the plan does not meet it.
    const bad = new Set((profile?.limits ?? []).filter((c) => !c.ok).map((c) => c.index));
    const limits = waypoints.flatMap((w, i) => {
      const l = w.lim;
      if (!l) return [];
      const color = bad.has(i) ? COL.amber : COL.ink;
      const at = x(pointDist[i] ?? 0);
      const out: { x: number; y: number; ceiling: boolean; color: string }[] = [];
      if (l.altHi != null) out.push({ x: at, y: y(l.altHi), ceiling: true, color });
      if (l.altLo != null) out.push({ x: at, y: y(l.altLo), ceiling: false, color });
      return out;
    });
    // Labels only where there is room (SIDs / STARs put many points close together); the first and
    // last always show.
    const GAP = 56;
    let lastX = -Infinity;
    marks.forEach((m, i) => {
      const end = marks.length - 1;
      const tooClose = m.x - lastX < GAP || (i !== end && marks[end].x - m.x < GAP);
      m.label = i === 0 || i === end || !tooClose;
      if (m.label) lastX = m.x;
    });
    const phase = [
      profile && profile.tocDist > 0 && profile.tocDist < total ? { label: 'TOC', x: x(profile.tocDist), y: y(profile.topAltFt) } : null,
      profile && profile.todDist != null && profile.todDist > 0 && profile.todDist < total ? { label: 'TOD', x: x(profile.todDist), y: y(profile.topAltFt) } : null,
    ].filter(Boolean) as { label: string; x: number; y: number }[];
    return { bars, segs, ticks, y, marks, limits, bad: bad.size, phase, highest, minClear: minClear as { ft: number; dist: number } | null, H };
  }, [size, terrain, profile, cruiseAltFt, waypoints]);

  return (
    <View style={styles.fill} onLayout={onLayout}>
      {chart ? (
        <>
          <View style={[styles.sky, { left: PAD.left, right: PAD.right, top: PAD.top, height: chart.H }]} />
          {chart.ticks.map((t) => (
            <View key={`t${t}`} style={[styles.gridLine, { top: chart.y(t), left: PAD.left, right: PAD.right }]}>
              <Text style={styles.tick}>{t === 0 ? '0' : `${fmt(t)}`}</Text>
            </View>
          ))}
          {chart.bars.map((b, i) => (
            <View key={i} style={{ position: 'absolute', left: b.left, width: b.width, top: b.top, bottom: PAD.bottom, backgroundColor: b.color }} />
          ))}
          {chart.marks.map((m, i) => (
            <View key={`m${i}`} style={[styles.markLine, { left: m.x, top: PAD.top, bottom: PAD.bottom - 4 }]} pointerEvents="none" />
          ))}
          {chart.segs.map((s, i) => (
            <View
              key={`s${i}`}
              style={{ position: 'absolute', left: s.left, top: s.top, width: s.width, height: 3, backgroundColor: COL.route, borderRadius: 1.5, transform: [{ rotate: `${s.angle}rad` }] }}
            />
          ))}
          {chart.limits.map((l, i) => (
            <View key={`lim${i}`} pointerEvents="none" style={[styles.limBar, { left: l.x - 8, top: l.y - (l.ceiling ? 0 : 5), borderColor: l.color }, l.ceiling ? styles.limCeil : styles.limFloor]} />
          ))}
          {chart.phase.map((p) => (
            <View key={p.label} style={[styles.phase, { left: p.x - 16, top: p.y - 20 }]}>
              <Text style={styles.phaseText}>{p.label}</Text>
            </View>
          ))}
          {chart.marks.map((m, i) => !m.label ? null : (
            <Text
              key={`l${i}`}
              numberOfLines={1}
              style={[styles.markLabel, { left: Math.min(Math.max(m.x - 40, 0), size.w - 80), bottom: 6 }]}
            >
              {m.ident}
            </Text>
          ))}
          <Text style={styles.summary} numberOfLines={1}>
            Highest ground {fmt(chart.highest.ft)} ft
            {chart.minClear ? ` · lowest clearance ${fmt(chart.minClear.ft)} ft` : ''}
            {chart.limits.length ? (chart.bad ? ` · ${chart.bad} procedure limit${chart.bad > 1 ? 's' : ''} to check` : ' · meets procedure limits') : ''}
            {!profile ? ' · set a cruise altitude for climb and descent' : ''}
            {terrain === null ? ' · ground not available offline yet' : ''}
          </Text>
          {terrain === undefined ? (
            <View style={styles.loading}>
              <ActivityIndicator size="small" />
              <Text style={styles.loadingText}>Loading terrain…</Text>
            </View>
          ) : null}
        </>
      ) : (
        <Text style={styles.empty}>{waypoints.length < 2 ? 'Add a departure and a destination to see the profile.' : 'Loading…'}</Text>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sky: { position: 'absolute', backgroundColor: COL.sky, borderRadius: 4 },
  gridLine: { position: 'absolute', height: StyleSheet.hairlineWidth, backgroundColor: COL.grid },
  tick: { position: 'absolute', right: '100%', marginRight: 6, top: -7, fontSize: 10, color: COL.faint, fontVariant: ['tabular-nums'] },
  markLine: { position: 'absolute', width: StyleSheet.hairlineWidth, backgroundColor: '#9aa3b2' },
  markLabel: { position: 'absolute', width: 80, textAlign: 'center', fontSize: 11, fontWeight: '700', color: COL.ink },
  phase: { position: 'absolute', width: 32, alignItems: 'center' },
  limBar: { position: 'absolute', width: 16, height: 5, borderLeftWidth: 1.5, borderRightWidth: 1.5 },
  limCeil: { borderTopWidth: 2 },
  limFloor: { borderBottomWidth: 2 },
  phaseText: { fontSize: 10, fontWeight: '800', color: COL.route },
  summary: { position: 'absolute', left: PAD.left, right: 110, top: 4, fontSize: 12, color: COL.faint },
  loading: { position: 'absolute', right: PAD.right, top: 2, flexDirection: 'row', alignItems: 'center', gap: 6 },
  loadingText: { fontSize: 12, color: COL.faint },
  empty: { margin: 16, fontSize: 14, color: COL.faint },
});
