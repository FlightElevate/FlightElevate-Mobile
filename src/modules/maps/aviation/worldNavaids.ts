// VORs and NDBs outside the US and Canada (world-navaids.json, built by
// scripts/build-world-navaids.py), added to the website's navaids.geojson when it is saved on the
// phone. The map, the search boxes and the route parser all read that one file.
// Community data, not official: every name says so, so it shows wherever the point does.
// Every navaid also gets its `country` here (../countries.ts decides which ones a person sees).

import { BOTH } from '../countries';

/** Raise after rebuilding world-navaids.json: phones then add the new list to their saved file. */
export const WORLD_NAVAIDS_VERSION = 2;

const MARK = ' (unofficial)';
export const isUnofficial = (name: string | null | undefined) => Boolean(name?.endsWith(MARK));

type Row = [ident: string, name: string, kind: number, lon: number, lat: number, country: string, magvar?: number];
export type WorldNavaids = { kinds: string[]; rows: Row[] };
// Navaids in Canada that are in the FAA's own file: both countries get them (the website's list).
const FAA_IN_CANADA = new Set('AP DA IXT PR UQQ XT YBL YCD YDC YEE YHZ YJQ YOC YPK YQB YQH YQL YTA YUC YUL YUY YVH YVO YVR YVV YXC YXU YXY YYB YZP YZT ZKI'.split(' '));

type Feature = { type: 'Feature'; properties: Record<string, unknown>; geometry: { type: string; coordinates: [number, number] } };

/** navaids.geojson text -> the same with the world list added. Safe to run on its own output. */
export function withWorldNavaids(text: string, world: WorldNavaids): string {
  const saved = (JSON.parse(text)?.features ?? []) as Feature[];
  const features = saved.filter((f) => !f.properties?.world);
  const have = new Map<string, [number, number][]>();
  for (const f of features) {
    const p = f.properties;
    const ident = String(p.ident ?? '');
    const at = have.get(ident);
    if (at) at.push(f.geometry.coordinates);
    else have.set(ident, [f.geometry.coordinates]);
    // FAA rows carry no country.
    p.country ??= FAA_IN_CANADA.has(ident) && f.geometry.coordinates[1] > 42.9 ? BOTH : 'US';
    // Canada comes from the same community source.
    if (p.source && !isUnofficial(p.name as string)) p.name = `${p.name ?? ''}${MARK}`;
  }
  for (const [ident, name, kind, lon, lat, country, magvar] of world.rows) {
    // Already there (some in Mexico and near the borders); the two sources can be a few miles apart.
    if (have.get(ident)?.some(([x, y]) => Math.abs(x - lon) < 0.2 && Math.abs(y - lat) < 0.2)) continue;
    features.push({
      type: 'Feature',
      properties: { ident, name: `${name.toUpperCase()}${MARK}`, kind: world.kinds[kind], freq: '', country, ...(magvar != null && { magvar }), world: true },
      geometry: { type: 'Point', coordinates: [lon, lat] },
    });
  }
  return JSON.stringify({ type: 'FeatureCollection', features });
}

/** The list itself: about 0.3 MB, so read only when it is needed. */
export const worldNavaids = (): WorldNavaids => require('./world-navaids.json') as WorldNavaids;
