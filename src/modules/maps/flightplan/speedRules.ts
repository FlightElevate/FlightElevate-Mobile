// US speed limits that apply to every flight (14 CFR 91.117), checked against the planned profile:
//   (a) below 10,000 ft MSL: 250 KIAS or less;
//   (b) at or below 2,500 ft AGL within 4 nm of the primary airport of a Class C or D area:
//       200 KIAS or less (a towered airport is taken as one; Class B primaries are covered by (a));
//   (c) under a Class B shelf or in a VFR corridor: 200 KIAS (not checked: needs the airspace shapes);
//   (d) if the aircraft's minimum safe airspeed is higher, it may be flown at that speed.
// Each problem comes with the speed to plan instead. The profile works in TAS; indicated airspeed
// is estimated as TAS less about 2 % per 1,000 ft (standard day). Planning reference only; ATC
// can authorize or assign other speeds.
import { cruiseAt, type Perf, type Profile } from './profile';

export type SpeedAirport = {
  ident: string;
  /** Field elevation, ft. */
  elevation: number | null;
  /** e.g. "US-FL", from the airport info file. */
  region?: string | null;
  /** Has a control tower (a TWR frequency). */
  towered: boolean;
};

export type SpeedNote = { level: 'warn' | 'ok' | 'tip'; text: string };

/** Rough indicated airspeed from true airspeed at an altitude (standard day). */
export const iasFromTas = (tas: number, altFt: number) => tas / (1 + (0.02 * Math.max(0, altFt)) / 1000);
/** True airspeed that gives this indicated airspeed at an altitude. */
export const tasForIas = (ias: number, altFt: number) => ias * (1 + (0.02 * Math.max(0, altFt)) / 1000);

/** US airport: region "US-..", or an ICAO code the US uses (K..., PA.., PH.., ...). */
export function isUsAirport(a: Pick<SpeedAirport, 'ident' | 'region'> | null | undefined): boolean {
  if (!a) return false;
  if (a.region) return /^US-/.test(a.region);
  return /^K[A-Z0-9]{3}$/.test(a.ident) || /^P[AFGHJKMOPW][A-Z0-9]{2}$/.test(a.ident);
}

const ft = (v: number) => Math.round(v).toLocaleString('en-US');
const kt = (v: number) => `${Math.round(v)} kt`;
const PHASE_NAME = { climb: 'Climb', cruise: 'Cruise', descent: 'Descent' } as const;
type Phase = keyof typeof PHASE_NAME;

export function speedRules({ profile, perf, dep, arr }: { profile: Profile | null; perf: Perf; dep: SpeedAirport | null; arr: SpeedAirport | null }): SpeedNote[] {
  if (!profile?.track?.length || !(isUsAirport(dep) || isUsAirport(arr))) return [];
  const notes: SpeedNote[] = [];
  const track = profile.track;
  const total = profile.totals.dist;
  // Phase by distance: up to the top of climb, from the top of descent, cruise between.
  const peak = track.reduce((best, p, i) => (p.alt > track[best].alt ? i : best), 0);
  const toc = profile.tocDist ?? track[peak].dist;
  const tod = profile.todDist ?? total;
  const phaseAt = (d: number): Phase => (d <= toc ? 'climb' : d >= tod ? 'descent' : 'cruise');
  const tasOf: Record<Phase, number> = { climb: perf.climbTas, cruise: cruiseAt(perf, profile.topAltFt).tas, descent: perf.descentTas };

  // (a) 250 KIAS below 10,000 ft MSL: the fastest indicated speed planned there, per phase.
  const worst: Partial<Record<Phase, { ias: number; alt: number }>> = {};
  for (const p of track) {
    if (p.alt >= 10000) continue;
    const ph = phaseAt(p.dist);
    const ias = iasFromTas(tasOf[ph], p.alt);
    if (!worst[ph] || ias > worst[ph]!.ias) worst[ph] = { ias, alt: p.alt };
  }
  let anyBelow10k = false;
  (Object.keys(worst) as Phase[]).forEach((ph) => {
    const w = worst[ph]!;
    anyBelow10k = true;
    if (w.ias <= 250.5) return;
    // At a fixed TAS the indicated speed is highest lowest down, so the worst point sets the TAS to plan.
    const fix =
      ph === 'cruise'
        ? `cruise at 10,000 ft or above, or plan about ${kt(tasForIas(250, w.alt))} TAS at ${ft(w.alt)} ft`
        : `plan a ${PHASE_NAME[ph].toLowerCase()} speed of about ${kt(tasForIas(250, w.alt))} TAS or less below 10,000 ft`;
    notes.push({
      level: 'warn',
      text: `${PHASE_NAME[ph]} ${kt(tasOf[ph])} TAS is about ${kt(w.ias)} indicated at ${ft(w.alt)} ft: 250 KIAS is the limit below 10,000 ft MSL (91.117(a)). Suggest: ${fix}.`,
    });
  });

  // (b) 200 KIAS within 4 nm of a towered (Class C or D) airport, at or below 2,500 ft AGL.
  const near = (a: SpeedAirport | null, ph: Phase, fromStart: boolean) => {
    if (!a?.towered || !isUsAirport(a)) return;
    const elev = a.elevation ?? 0;
    let worstIas = 0;
    let at = 0;
    for (const p of track) {
      const d = fromStart ? p.dist : total - p.dist;
      if (d > 4 || p.alt > elev + 2500) continue;
      const ias = iasFromTas(tasOf[phaseAt(p.dist)], p.alt);
      if (ias > worstIas) (worstIas = ias), (at = p.alt);
    }
    if (worstIas > 200.5) {
      notes.push({
        level: 'warn',
        text: `${a.ident} has a tower: if it is Class C or D, 200 KIAS is the limit within 4 nm and at or below ${ft(elev + 2500)} ft (2,500 ft AGL) (91.117(b)). ${PHASE_NAME[ph]} ${kt(tasOf[ph])} TAS is about ${kt(worstIas)} indicated there. Suggest about ${kt(tasForIas(200, at))} TAS or less near ${a.ident}, unless ATC authorizes more.`,
      });
    }
  };
  near(dep, 'climb', true);
  near(arr, 'descent', false);

  if (!notes.length && anyBelow10k) notes.push({ level: 'ok', text: 'Within 250 KIAS below 10,000 ft MSL and 200 KIAS near towered airports (91.117).' });
  notes.push({
    level: 'tip',
    text: 'Also 200 KIAS under a Class B shelf or in a VFR corridor (91.117(c)). If the minimum safe airspeed is higher than a limit, fly that speed (91.117(d)). Indicated speeds are estimated from TAS.',
  });
  return notes;
}
