// Idents repeat around the world, and the airport and navaid lists are worldwide: a same-named
// point on another continent must not join the route. Same limits as the website (routePoints.js).
import { distanceNm } from '../aviation/navMath';

type Place = { lon: number; lat: number };

const NEAR_LAST_NM = 1000; // this close to the point before: always fine
const ONE_END_NM = 2500; // only one end of the route known
const DETOUR_NM = 5000; // extra distance flown, over going direct: a round trip across the US
const DETOUR_SHORT_NM = 2000; // short airport codes: that list is worldwide, so matches come closer

const d = (a: Place, b: Place) => distanceNm(a.lon, a.lat, b.lon, b.lat);

/**
 * Could `p` be on this route? from / to: the airports at its ends, last: the point before it (any
 * may be missing). A 4-letter airport code is unique, so it always passes when that is what was typed
 * (`typed`): MSR is also the short code of an airport in Turkey. Generous on purpose: it
 * only stops points a continent away, never a long leg or a round trip.
 */
export function plausible(p: Place & { type: string; ident: string }, { from, to, last }: { from?: Place | null; to?: Place | null; last?: Place | null }, typed = p.ident): boolean {
  const airport = p.type === 'airport';
  const icao = airport && /^[A-Z]{4}$/.test(p.ident);
  if (icao && typed === p.ident) return true;
  if (last && d(last, p) <= NEAR_LAST_NM) return true;
  if (from && to) return d(from, p) + d(p, to) <= d(from, to) + (airport && !icao ? DETOUR_SHORT_NM : DETOUR_NM);
  const end = from || to || last;
  return !end || d(end, p) <= ONE_END_NM;
}

/** Note for a name found only too far away. */
export function tooFarNote(p: Place & { ident: string; name?: string }, from: Place): string {
  const nm = Math.round(d(from, p)).toLocaleString('en-US');
  return `Not found near this route. The nearest ${p.ident} we have is ${nm} nm away${p.name ? `, ${p.name}` : ''}, so it was not added`;
}
