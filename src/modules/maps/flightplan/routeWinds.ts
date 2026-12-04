// Winds aloft for flight planning: every altitude of the GFS forecast closest to now, loaded once,
// and a windAt(lon, lat, altFt) that blends the two altitudes around altFt. Used by the nav log,
// Altitudes and Profile to work out ground speed. Port of the website's winds/routeWinds.js.
import { useEffect, useMemo, useRef, useState } from 'react';

import type { Wind } from './profile';
import { LEVELS, loadWindGrid, loadWindsMeta, sampleGrid, windOf, type WindFrame, type WindGrid, type WindLevel, type WindsMeta } from './windsData';

export const ALT_LEVELS: (WindLevel & { ft: number })[] = LEVELS.filter((l): l is WindLevel & { ft: number } => typeof l.ft === 'number');

export type WindGrids = Record<string, WindGrid | 'error'>;
export type WindAtFn = (lon: number, lat: number, altFt: number) => Wind | null;

// grids: { levelId: grid }. Below the lowest level its wind is used, above the highest likewise.
export function makeWindAt(grids: WindGrids): WindAtFn | null {
  const levels = ALT_LEVELS.filter((l) => grids[l.id] && grids[l.id] !== 'error');
  if (!levels.length) return null;
  const uvAt = (l: WindLevel, lon: number, lat: number) => sampleGrid(grids[l.id] as WindGrid, lon, lat);
  return (lon, lat, altFt) => {
    let lo = levels[0];
    let hi = levels[levels.length - 1];
    for (let i = 0; i < levels.length - 1; i++) {
      if (altFt >= levels[i].ft && altFt <= levels[i + 1].ft) {
        lo = levels[i];
        hi = levels[i + 1];
        break;
      }
    }
    if (altFt <= levels[0].ft) hi = lo;
    if (altFt >= levels[levels.length - 1].ft) lo = hi;
    const a = uvAt(lo, lon, lat);
    const b = hi === lo ? a : uvAt(hi, lon, lat);
    if (!a || !b) return null;
    const w = hi === lo ? 0 : (altFt - lo.ft) / (hi.ft - lo.ft);
    const u = a.u + (b.u - a.u) * w;
    const v = a.v + (b.v - a.v) * w;
    const r = windOf(u, v);
    return { dir: r.dir, speed: r.kt, temp: a.t + (b.t - a.t) * w };
  };
}

export type RouteWinds = {
  meta: WindsMeta | null;
  frame: WindFrame | null;
  grids: WindGrids;
  error: string;
  ready: boolean;
  windAt: WindAtFn | null;
  /** Try the forecast again after "could not be loaded". */
  retry: () => void;
};

// active: load when true (and keep what was loaded).
export function useRouteWinds(active: boolean): RouteWinds {
  const [meta, setMeta] = useState<WindsMeta | null>(null);
  const [grids, setGrids] = useState<WindGrids>({});
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const started = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (!active || started.current) return;
    started.current = true;
    setError('');
    loadWindsMeta().then(
      (m) => {
        if (!alive.current) return;
        setMeta(m);
        const f = m.frames[m.nowIndex];
        for (const l of ALT_LEVELS) {
          loadWindGrid(m.run, f.fh, l.id).then(
            (g) => alive.current && setGrids((s) => ({ ...s, [l.id]: g })),
            () => alive.current && setGrids((s) => ({ ...s, [l.id]: 'error' })),
          );
        }
      },
      () => {
        started.current = false; // try again next time it's wanted
        if (alive.current) setError('Winds aloft forecast could not be loaded right now.');
      },
    );
  }, [active, attempt]);
  const ready = ALT_LEVELS.every((l) => grids[l.id]);
  const windAt = useMemo(() => (ready ? makeWindAt(grids) : null), [ready, grids]);
  const frame = meta ? meta.frames[meta.nowIndex] : null;
  return { meta, frame, grids, error, ready, windAt, retry: () => setAttempt((n) => n + 1) };
}
