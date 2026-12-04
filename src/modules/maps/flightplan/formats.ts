// Route files other apps open: Garmin .fpl (FlightPlan v1), GPX 1.1 route, KML, and the
// ForeFlight link. Input: the plan's waypoints. Coordinates keep the source values to 6 decimals
// (about 0.1 m); nothing is moved or rounded further. The app shares these as text (Share API).
import type { Waypoint } from './flightPlan';

type Point = Pick<Waypoint, 'ident' | 'name' | 'type' | 'lon' | 'lat'> & { kind?: string };

const xml = (s: unknown): string =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
const deg = (v: number): string => Number(v).toFixed(6);
const okPoint = (w: Point | null | undefined): w is Point => !!w && Number.isFinite(w.lon) && Number.isFinite(w.lat);

// Garmin waypoint types. A navaid's kind (from the nav data) tells VOR from NDB when known.
export function garminType(w: Pick<Point, 'type' | 'kind'>): string {
  if (w.type === 'airport') return 'AIRPORT';
  if (w.type === 'navaid') return /NDB/i.test(w.kind || '') ? 'NDB' : 'VOR';
  if (w.type === 'fix') return 'INT';
  return 'USER WAYPOINT';
}

// Garmin identifiers: upper-case letters and digits, at most 6 (user points get a made-up one).
function garminId(w: Point, i: number): string {
  const id = String(w.ident || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return id && id.length <= 6 ? id : `WPT${String(i + 1).padStart(3, '0')}`;
}

export function toGarminFpl(waypoints: readonly Point[], { name = '', created = new Date() }: { name?: string; created?: Date } = {}): string {
  const pts = waypoints.filter(okPoint).map((w, i) => ({ ...w, gid: garminId(w, i), gtype: garminType(w) }));
  // The table lists each point once; the route may pass one twice.
  const table = [...new Map(pts.map((p) => [`${p.gid}|${p.gtype}`, p])).values()];
  const routeName = (name || pts.map((p) => p.gid).filter((_, i, a) => i === 0 || i === a.length - 1).join(' ')).slice(0, 25);
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<flight-plan xmlns="http://www8.garmin.com/xmlschemas/FlightPlan/v1">',
    `  <created>${created.toISOString().replace(/\.\d{3}Z$/, 'Z')}</created>`,
    '  <waypoint-table>',
    ...table.map((p) => `    <waypoint><identifier>${xml(p.gid)}</identifier><type>${p.gtype}</type><country-code></country-code><lat>${deg(p.lat)}</lat><lon>${deg(p.lon)}</lon><comment>${xml(p.name || '')}</comment></waypoint>`),
    '  </waypoint-table>',
    '  <route>',
    `    <route-name>${xml(routeName)}</route-name>`,
    '    <flight-plan-index>1</flight-plan-index>',
    ...pts.map((p) => `    <route-point><waypoint-identifier>${xml(p.gid)}</waypoint-identifier><waypoint-type>${p.gtype}</waypoint-type><waypoint-country-code></waypoint-country-code></route-point>`),
    '  </route>',
    '</flight-plan>',
    '',
  ].join('\n');
}

export function toGpx(waypoints: readonly Point[], { name = '' }: { name?: string } = {}): string {
  const pts = waypoints.filter(okPoint);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="FlightElevate" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <rte>',
    `    <name>${xml(name)}</name>`,
    ...pts.map((w) => `    <rtept lat="${deg(w.lat)}" lon="${deg(w.lon)}"><name>${xml(w.ident || '')}</name>${w.name ? `<desc>${xml(w.name)}</desc>` : ''}</rtept>`),
    '  </rte>',
    '</gpx>',
    '',
  ].join('\n');
}

export function toKml(waypoints: readonly Point[], { name = '' }: { name?: string } = {}): string {
  const pts = waypoints.filter(okPoint);
  const coords = pts.map((w) => `${deg(w.lon)},${deg(w.lat)},0`).join(' ');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2">',
    '  <Document>',
    `    <name>${xml(name)}</name>`,
    `    <Placemark><name>${xml(name || 'Route')}</name><LineString><tessellate>1</tessellate><coordinates>${coords}</coordinates></LineString></Placemark>`,
    ...pts.map((w) => `    <Placemark><name>${xml(w.ident || '')}</name><Point><coordinates>${deg(w.lon)},${deg(w.lat)},0</coordinates></Point></Placemark>`),
    '  </Document>',
    '</kml>',
    '',
  ].join('\n');
}

/** "KAUS DCT KDAL": the departure, what was typed between, the destination. */
export function foreflightRoute(plan: { waypoints: readonly { ident: string }[]; route: string }): string {
  const from = plan.waypoints[0]?.ident || '';
  const to = plan.waypoints.at(-1)?.ident || '';
  const words = String(plan.route || '').toUpperCase().split(/\s+/).filter(Boolean).filter((w, i, all) => !((i === 0 && w === from) || (i === all.length - 1 && w === to)));
  return [from, ...(words.length ? words : ['DCT']), to].filter(Boolean).join(' ');
}

/**
 * foreflightmobile:// link that opens the route in ForeFlight (iPhone / iPad). ForeFlight finds
 * points by name, so there is no link when a point is one of your own (use the .fpl file then).
 */
export function foreflightLink({ waypoints, route, speedKt, fuelGph, altFt, tail, departAt }: { waypoints: readonly Point[]; route?: string; speedKt?: number | null; fuelGph?: number | null; altFt?: number | null; tail?: string; departAt?: Date | null }): string | null {
  if (waypoints.length < 2 || waypoints.some((w) => w.type === 'user' || !w.ident)) return null;
  const parts = [route || waypoints.map((w) => w.ident).join(' ')];
  if (speedKt && speedKt > 0) parts.push(`${speedKt}kts`);
  if (fuelGph && fuelGph > 0) parts.push(`${fuelGph}gph`);
  if (altFt && altFt > 0) parts.push(`${altFt}ft`);
  if (tail) parts.push(tail.toUpperCase());
  if (departAt) parts.push(departAt.toISOString().replace(/[-]/g, '').replace(/\.\d{3}Z$/, 'Z'));
  return `foreflightmobile://maps/search?q=${encodeURIComponent(parts.join(' ')).replace(/%20/g, '+')}`;
}
