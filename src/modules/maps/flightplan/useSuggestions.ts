// Suggestions while typing a point: airports by code (KMIA, MIA) or name ("Miami", "Palm Beach")
// from the second letter, and, unless airportsOnly, navaids and fixes whose ident starts with what
// was typed. Nearest first. Used by the route strip's From / To and add boxes.
import { useEffect, useMemo, useState } from 'react';

import { loadAirportIndex, searchAirports, type IndexedAirport } from '../aviation/airportSearch';
import { distanceNm } from '../aviation/navMath';
import { waypointFromAirport, type Waypoint } from './flightPlan';
import { loadNavData } from './navData';
import type { NavData } from './routeParser';

export type Suggestion = { key: string; wp: Waypoint };

let airportIndex: IndexedAirport[] | null = null;

export function useSuggestions(text: string, { airportsOnly = false, near = null, limit = 8 }: { airportsOnly?: boolean; near?: [number, number] | null; limit?: number } = {}): Suggestion[] {
  const q = text.trim().toUpperCase();
  const [index, setIndex] = useState<IndexedAirport[] | null>(airportIndex);
  const [nav, setNav] = useState<NavData | null>(null);
  const wanted = q.length >= 2 && !/\s/.test(q);

  useEffect(() => {
    if (!wanted || index) return;
    let live = true;
    loadAirportIndex().then(
      (list) => {
        airportIndex = list;
        if (live) setIndex(list);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [wanted, index]);

  // Navaids and fixes (a large file) load the first time something is typed.
  useEffect(() => {
    if (airportsOnly || !wanted || nav) return;
    let live = true;
    loadNavData().then(
      (n) => live && setNav(n),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [airportsOnly, wanted, nav]);

  return useMemo(() => {
    if (!wanted) return [];
    // Best match first; among equal matches the nearest (a pilot typing "MI" near Miami wants KMIA,
    // not the biggest airport in the world whose name starts with MI).
    const found = index ? searchAirports(index, q, { limit: 3000, near }) : [];
    if (near) found.sort((a, b) => b.score - a.score || (a.dist ?? 0) - (b.dist ?? 0));
    const out: Suggestion[] = found.slice(0, airportsOnly ? limit : Math.ceil(limit / 2)).map((a) => ({
      key: `a-${a.ident}-${a.lon}-${a.lat}`,
      wp: waypointFromAirport(a),
    }));
    if (!airportsOnly && nav) {
      const navHits: Waypoint[] = [];
      for (const [ident, list] of nav.byIdent) {
        if (!ident.startsWith(q)) continue;
        navHits.push(...list);
        if (navHits.length > 400) break;
      }
      if (near) navHits.sort((a, b) => distanceNm(near[0], near[1], a.lon, a.lat) - distanceNm(near[0], near[1], b.lon, b.lat));
      navHits.sort((a, b) => Number(b.ident === q) - Number(a.ident === q));
      navHits.slice(0, limit - out.length).forEach((w) => out.push({ key: `n-${w.type}-${w.ident}-${w.lon}-${w.lat}`, wp: w }));
    }
    return out.slice(0, limit);
  }, [wanted, q, index, nav, near, airportsOnly, limit]);
}
