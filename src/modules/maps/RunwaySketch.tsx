import { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { Runway } from './aviation';

/**
 * Runways drawn to scale and true north up, from their end positions (or heading and length when
 * positions are missing), like the website's RunwaySketch. The runway end most into the wind is
 * green, with an arrow for the wind. Plain Views (no SVG): each runway is a rotated rectangle.
 */
type Wind = { dir: number | null; speed: number; gust?: number | null; variable?: boolean } | null | undefined;

const C = { bg: '#f8fafc', paved: '#475569', soft: '#a3b18a', centre: '#ffffff', label: '#1e293b', best: '#059669', north: '#64748b', wind: '#0284c7', empty: '#cbd5e1' };
const SOFT = new Set(['Turf', 'Dirt', 'Gravel', 'Grass', 'Sand']);

export default memo(function RunwaySketch({
  runways,
  size = 96,
  labels = false,
  highlight,
  wind,
  background = C.bg,
}: {
  runways: readonly Runway[] | null | undefined;
  size?: number;
  labels?: boolean;
  /** Runway end ident to draw green (most into the wind). */
  highlight?: string | null;
  wind?: Wind;
  background?: string;
}) {
  const shapes = useMemo(() => {
    const list = (runways || []).filter((r) => (r.leEnd && r.heEnd) || r.leHdg != null);
    if (!list.length) return null;
    const ref = list.find((r) => r.leEnd)?.leEnd || [0, 0];
    const kx = Math.cos((ref[1] * Math.PI) / 180) * 111320;
    const toXY = ([lon, lat]: [number, number]): [number, number] => [(lon - ref[0]) * kx, -(lat - ref[1]) * 111320];
    const segs = list.map((r) => {
      let a: [number, number];
      let b: [number, number];
      if (r.leEnd && r.heEnd) {
        a = toXY(r.leEnd);
        b = toXY(r.heEnd);
      } else {
        const half = ((r.length || 3000) * 0.3048) / 2;
        const t = ((r.leHdg ?? 0) * Math.PI) / 180;
        a = [-Math.sin(t) * half, Math.cos(t) * half];
        b = [Math.sin(t) * half, -Math.cos(t) * half];
      }
      return { r, a, b, w: (r.width || 75) * 0.3048 };
    });
    const xs = segs.flatMap((s) => [s.a[0], s.b[0]]);
    const ys = segs.flatMap((s) => [s.a[1], s.b[1]]);
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 300);
    const cx = (Math.max(...xs) + Math.min(...xs)) / 2;
    const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
    const pad = labels ? 0.2 : 0.14;
    const scale = (size * (1 - 2 * pad)) / span;
    const P = ([x, y]: [number, number]): [number, number] => [size / 2 + (x - cx) * scale, size / 2 + (y - cy) * scale];
    return segs.map((s) => ({ ...s, a: P(s.a), b: P(s.b), w: Math.min(Math.max(s.w * scale, size / 26), size / 11) }));
  }, [runways, size, labels]);

  const box = { width: size, height: size, backgroundColor: background };
  if (!shapes) {
    return (
      <View style={[styles.box, box]} accessibilityLabel="No runway layout">
        <Bar a={[size * 0.3, size * 0.7]} b={[size * 0.7, size * 0.3]} w={size / 12} color={C.empty} />
      </View>
    );
  }

  const fontSize = Math.max(size / 17, 9);
  const label = (pt: [number, number], other: [number, number], text: string | null, on: boolean) => {
    if (!text) return null;
    const dx = pt[0] - other[0];
    const dy = pt[1] - other[1];
    const len = Math.hypot(dx, dy) || 1;
    const off = size * 0.075;
    const x = pt[0] + (dx / len) * off;
    const y = pt[1] + (dy / len) * off;
    return (
      <Text key={`${text}-l`} style={[styles.label, { left: x - 20, top: y - fontSize * 0.65, fontSize, color: on ? C.best : C.label }]}>
        {text}
      </Text>
    );
  };
  const showWind = labels && wind && !wind.variable && wind.dir != null && wind.speed > 0;
  const wr = ((wind?.dir ?? 0) * Math.PI) / 180;
  const L = size * 0.16;
  const ax = size * 0.15;
  const ay = size * 0.26;

  return (
    <View style={[styles.box, box]} accessibilityLabel="Runway layout, north up">
      {shapes.map(({ r, a, b, w }) => {
        const on = !!highlight && (r.le === highlight || r.he === highlight);
        return (
          <View key={r.name} style={StyleSheet.absoluteFill} pointerEvents="none">
            <Bar a={a} b={b} w={w} color={SOFT.has(r.surface) ? C.soft : C.paved} />
            <Bar a={a} b={b} w={Math.max(w / 10, 0.8)} color={C.centre} opacity={0.75} inset={w * 0.6} />
            {labels ? label(a, b, r.le, on && r.le === highlight) : null}
            {labels ? label(b, a, r.he, on && r.he === highlight) : null}
          </View>
        );
      })}
      <Text style={[styles.north, { fontSize: Math.max(size / 12, 9), right: size * 0.05, top: size * 0.04 }]}>N↑</Text>
      {showWind ? (
        <>
          {/* The arrow points the way the wind blows, coming in from its direction. */}
          <Bar a={[ax + (Math.sin(wr) * L) / 2, ay - (Math.cos(wr) * L) / 2]} b={[ax - (Math.sin(wr) * L) / 2, ay + (Math.cos(wr) * L) / 2]} w={size / 70 + 1.5} color={C.wind} />
          <Text
            style={[
              styles.arrowHead,
              {
                fontSize: size / 14 + 4,
                left: ax - (Math.sin(wr) * L) / 2 - 8,
                top: ay + (Math.cos(wr) * L) / 2 - (size / 14 + 4) * 0.62,
                transform: [{ rotate: `${(wind!.dir ?? 0) + 180}deg` }],
              },
            ]}
          >
            ▲
          </Text>
          <Text style={[styles.windText, { fontSize: Math.max(size / 20, 9), left: ax - 30, top: ay - L / 2 - size * 0.09 }]}>
            {wind!.speed}
            {wind!.gust ? `G${wind!.gust}` : ''} kt
          </Text>
        </>
      ) : null}
    </View>
  );
});

/** A straight bar from a to b, w thick (a rotated View). `inset` trims both ends. */
function Bar({ a, b, w, color, opacity = 1, inset = 0 }: { a: [number, number]; b: [number, number]; w: number; color: string; opacity?: number; inset?: number }) {
  const len = Math.max(0, Math.hypot(b[0] - a[0], b[1] - a[1]) - inset * 2);
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  return (
    <View
      style={{
        position: 'absolute',
        left: mx - len / 2,
        top: my - w / 2,
        width: len,
        height: w,
        backgroundColor: color,
        opacity,
        transform: [{ rotate: `${angle}rad` }],
      }}
    />
  );
}

const styles = StyleSheet.create({
  box: { position: 'relative', overflow: 'hidden', borderRadius: 10 },
  label: { position: 'absolute', width: 40, textAlign: 'center', fontWeight: '700' },
  north: { position: 'absolute', fontWeight: '700', color: C.north },
  arrowHead: { position: 'absolute', width: 16, textAlign: 'center', color: C.wind },
  windText: { position: 'absolute', width: 60, textAlign: 'center', fontWeight: '700', color: C.wind },
});
