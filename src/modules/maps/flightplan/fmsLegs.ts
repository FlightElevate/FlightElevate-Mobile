// The briefing LEGS page (Part 91 / 135): the flight plan as the cockpit FMS / G5000 shows it, so
// the pilot can check the box against it line by line. Every point in flying order, grouped into
// Departure, Enroute, Arrival, Approach and Missed approach; for each: how it is reached (airway or
// procedure), magnetic course and distance, the charted altitude / speed restriction, the planned
// altitude, speed and time there, and fuel on board. Legs that end on an altitude or vectors
// ("(1500)"), holds, TOC and TOD are rows of their own, as in the FMS.
//
// Pure: no app imports (types only), so the same file is tested with node and ported to the website.

import type { HoldInfo, LegInfo, PreLeg } from './legDetail';

/** The parts of a route point the page reads (flightPlan.ts Waypoint). */
export type LegsPoint = {
  type: string;
  ident: string;
  name?: string;
  kind?: string;
  freq?: string;
  lon: number;
  lat: number;
  magvar?: number | null;
  proc?: string;
  via?: string;
  limit?: string;
  lim?: { altLo?: number | null; altHi?: number | null; spd?: number | null; spdType?: 'at' | 'above' | 'below' | null; phase?: 'climb' | 'descent' } | null;
  arc?: { turn: 'L' | 'R' } | null;
  leg?: LegInfo | null;
  pre?: PreLeg[];
  hold?: HoldInfo | null;
};

/** What the profile and fuel log give (profile.ts / fuel.ts); all optional. */
export type LegsProfile = {
  pointDist: number[];
  pointMinutes: number[];
  pointAlt: number[];
  tocDist: number;
  todDist: number | null;
  reachedCruise: boolean;
  cruiseAltFt: number;
  /** Highest altitude reached (below the cruise altitude on a short flight). */
  topAltFt?: number;
  totals: { dist: number; minutes: number };
  limits: { index: number; ok: boolean; note: string | null }[];
};
export type LegsFuelRow = { kind: string; dist: number; minutes: number | null; remaining: number | null };
export type LegsSpeeds = { climbTas: number; cruiseTas: number; descentTas: number };

export type LegsSection = 'origin' | 'departure' | 'enroute' | 'arrival' | 'approach' | 'missed' | 'destination';

export type LegsRow =
  | { kind: 'header'; section: LegsSection; text: string }
  | {
      kind: 'point';
      key: string;
      /** Index in the route (plan.waypoints); null for missed-approach points. */
      index: number | null;
      ident: string;
      name: string;
      /** AIRPORT, VOR, VORTAC, NDB, FIX, RWY, USER. */
      what: string;
      freq: string | null;
      /** Airway or procedure the leg to it is flown on; "DCT" when direct. */
      via: string;
      /** Magnetic course to it, whole degrees, null for the first point. */
      course: number | null;
      /** Leg distance and distance flown so far, NM. */
      dist: number | null;
      cumDist: number | null;
      role: LegInfo['role'];
      arc: 'L' | 'R' | null;
      /** Charted restriction text ("+3000 MAX 210K"), as numbers, and whether the plan meets it. */
      restriction: string;
      lim: LegsPoint['lim'];
      restrictionOk: boolean | null;
      restrictionNote: string | null;
      /** Planned altitude ft, speed kt (IAS), minutes from takeoff, fuel left (gal). */
      altFt: number | null;
      iasKt: number | null;
      minutes: number | null;
      fuelGal: number | null;
    }
  | { kind: 'pseudo'; key: string; ident: string; text: string; course: number | null; heading: boolean; altFt: number | null; minutes: number | null; fuelGal: number | null }
  | { kind: 'hold'; key: string; ident: string; course: number | null; turn: 'L' | 'R'; legNm: number | null; altFt: number | null; text: string };

export type LegsFooter = { dest: string; minutes: number | null; dist: number; fuelGal: number | null };

const R = 3440.065;
const rad = (d: number) => (d * Math.PI) / 180;
const norm = (d: number) => ((Math.round(d) % 360) + 360) % 360 || 360;

export function distNm(a: { lon: number; lat: number }, b: { lon: number; lat: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function trueCourseDeg(a: { lon: number; lat: number }, b: { lon: number; lat: number }): number {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Magnetic = true - east variation. */
export const magnetic = (trueDeg: number, varEast: number | null | undefined) => norm(trueDeg - (varEast ?? 0));

const iasOf = (tas: number, altFt: number) => tas / (1 + (0.02 * Math.max(0, altFt)) / 1000);

export function whatOf(p: Pick<LegsPoint, 'type' | 'kind' | 'ident'>): string {
  if (/^RW\d/.test(p.ident)) return 'RWY';
  if (p.type === 'airport') return 'AIRPORT';
  if (p.type === 'navaid') return (p.kind || 'NAVAID').toUpperCase();
  if (p.type === 'fix' || p.type === 'proc') return 'FIX';
  return 'USER';
}

function sectionOf(p: LegsPoint, i: number, last: number, sid: string | undefined): LegsSection {
  if (i === 0) return 'origin';
  if (p.proc === '@APP') return 'approach';
  // The SID is the procedure the route starts with; any other procedure is the arrival.
  if (p.proc) return sid && p.proc === sid ? 'departure' : 'arrival';
  if (i === last) return 'destination';
  return 'enroute';
}

const HEAD: Record<LegsSection, string> = {
  origin: 'Origin',
  departure: 'Departure',
  enroute: 'Enroute',
  arrival: 'Arrival',
  approach: 'Approach',
  missed: 'Missed approach',
  destination: 'Destination',
};

/**
 * points     plan.waypoints in order (departure first, destination last)
 * missed     plan.approach.missed (drawn dashed, not in the distance)
 * legsMc     magnetic course of each leg from computePlan (legs[i].mc), when known
 * profile    flyProfile(...) at the cruise altitude, or null
 * fuel       fuelLog(...) rows, or [] (gives fuel on board at each point, TOC, TOD)
 * speeds     climb / cruise / descent TAS
 * names      procedure title by route word ("@APP" -> "RNAV (GPS) RWY 08")
 */
export function buildLegs({
  points,
  missed = [],
  legsMc = [],
  profile = null,
  fuel = [],
  speeds = null,
  names = {},
  dest = null,
}: {
  points: readonly LegsPoint[];
  missed?: readonly LegsPoint[];
  legsMc?: readonly (number | null | undefined)[];
  profile?: LegsProfile | null;
  fuel?: readonly LegsFuelRow[];
  speeds?: LegsSpeeds | null;
  names?: Record<string, string>;
  /** Destination airport ident for the footer (the route may end at the runway). */
  dest?: string | null;
}): { rows: LegsRow[]; footer: LegsFooter | null } {
  const rows: LegsRow[] = [];
  if (!points.length) return { rows, footer: null };
  const last = points.length - 1;
  const fuelPoints = fuel.filter((f) => f.kind === 'point');
  const landing = fuel.find((f) => f.kind === 'landing') ?? null;
  const start = fuel.find((f) => f.kind === 'start') ?? null;
  const toc = fuel.find((f) => f.kind === 'toc') ?? null;
  const tod = fuel.find((f) => f.kind === 'tod') ?? null;
  const fuelAt = (i: number) => (i === 0 ? (start?.remaining ?? null) : i === last ? (landing?.remaining ?? null) : (fuelPoints[i - 1]?.remaining ?? null));
  const limitAt = (i: number) => profile?.limits.find((l) => l.index === i) ?? null;
  const speedAt = (dist: number, alt: number): number | null => {
    if (!speeds || !profile) return null;
    const tas = dist < profile.tocDist || !profile.reachedCruise ? speeds.climbTas : profile.todDist != null && dist > profile.todDist ? speeds.descentTas : speeds.cruiseTas;
    return Math.round(iasOf(tas, alt));
  };

  let section: LegsSection | null = null;
  let headProc: string | undefined;
  const sid = points[1]?.proc && points[1].proc !== '@APP' ? points[1].proc : undefined;
  let cum = 0;
  let tocDone = !profile || !profile.reachedCruise || !(profile.tocDist > 0);
  let todDone = !profile || profile.todDist == null;

  const pseudoAt = (name: 'TOC' | 'TOD', row: LegsFuelRow | null, alt: number | null) =>
    rows.push({ kind: 'pseudo', key: `${name}`, ident: name, text: name === 'TOC' ? 'Top of climb' : 'Top of descent', course: null, heading: false, altFt: alt, minutes: row?.minutes ?? null, fuelGal: row?.remaining ?? null });

  points.forEach((p, i) => {
    const prev = i > 0 ? points[i - 1] : null;
    const legDist = prev ? (profile ? profile.pointDist[i] - profile.pointDist[i - 1] : distNm(prev, p)) : null;
    const nextCum = legDist == null ? 0 : cum + legDist;

    const sec = sectionOf(p, i, last, sid);
    if (sec !== section || (p.proc && p.proc !== headProc && sec !== 'destination')) {
      const proc = p.proc ? names[p.proc] || p.proc : '';
      const text = sec === 'origin' || sec === 'destination' ? HEAD[sec] : proc ? `${HEAD[sec]} · ${proc}` : HEAD[sec];
      rows.push({ kind: 'header', section: sec, text });
      section = sec;
      headProc = p.proc;
    }

    // TOC / TOD fall on this leg: their rows go under its section, before the point.
    if (profile && !tocDone && profile.tocDist <= nextCum + 1e-6 && i > 0) {
      pseudoAt('TOC', toc, profile.topAltFt ?? profile.cruiseAltFt);
      tocDone = true;
    }
    if (profile && !todDone && profile.todDist != null && profile.todDist <= nextCum + 1e-6 && i > 0) {
      pseudoAt('TOD', tod, profile.topAltFt ?? profile.cruiseAltFt);
      todDone = true;
    }

    // Legs before the point that end on an altitude or vectors.
    (p.pre || []).forEach((pre, k) =>
      rows.push({
        kind: 'pseudo',
        key: `${i}:pre${k}`,
        ident: pre.ident,
        text: `${pre.heading ? 'Heading' : 'Course'}${pre.course != null ? ` ${String(norm(pre.course)).padStart(3, '0')}°` : ''}${pre.altFt != null ? ` to ${Math.round(pre.altFt).toLocaleString('en-US')} ft` : pre.ident === '(VECTORS)' ? ', expect vectors' : ''}`,
        course: pre.course != null ? norm(pre.course) : null,
        heading: pre.heading,
        altFt: pre.altFt,
        minutes: null,
        fuelGal: null,
      }),
    );

    const charted = p.leg?.course;
    const course = prev ? (charted != null && p.leg?.path !== 'DF' && p.leg?.path !== 'TF' ? norm(charted) : legsMc[i - 1] != null ? norm(legsMc[i - 1] as number) : magnetic(trueCourseDeg(prev, p), p.magvar ?? prev.magvar)) : null;
    const lim = limitAt(i);
    const altFt = profile ? Math.round(profile.pointAlt[i]) : null;
    rows.push({
      kind: 'point',
      key: `${i}:${p.ident}`,
      index: i,
      ident: p.ident,
      name: p.name || '',
      what: whatOf(p),
      freq: p.freq || null,
      via: i === 0 ? '' : p.via || (p.proc ? (p.proc === '@APP' ? 'APPR' : procShort(p.proc)) : 'DCT'),
      course,
      dist: legDist == null ? null : Math.round(legDist * 10) / 10,
      cumDist: Math.round(nextCum * 10) / 10,
      role: p.leg?.role ?? null,
      arc: p.arc?.turn ?? null,
      restriction: p.limit || '',
      lim: p.lim ?? null,
      restrictionOk: lim ? lim.ok : null,
      restrictionNote: lim?.note ?? null,
      altFt,
      iasKt: profile && altFt != null && i > 0 && i < last ? speedAt(nextCum, altFt) : null,
      minutes: profile ? Math.round(profile.pointMinutes[i]) : null,
      fuelGal: fuelAt(i),
    });
    cum = nextCum;

    if (p.hold) {
      const h = p.hold;
      rows.push({
        kind: 'hold',
        key: `${i}:hold`,
        ident: p.ident,
        course: h.course != null ? norm(h.course) : null,
        turn: h.turn,
        legNm: h.legNm,
        altFt: h.altFt,
        text: `Hold at ${p.ident}${h.course != null ? `, inbound ${String(norm(h.course)).padStart(3, '0')}°` : ''}, ${h.turn === 'L' ? 'left' : 'right'} turns${h.legNm ? `, ${h.legNm} NM legs` : ''}${h.path === 'HF' ? ' (one turn, course reversal)' : h.path === 'HA' ? ' (to the altitude)' : ''}`,
      });
    }
  });

  if (missed.length) {
    rows.push({ kind: 'header', section: 'missed', text: HEAD.missed });
    let prev: LegsPoint = points[last];
    // The missed approach starts at the MAP, already the last row: keep its leg details only.
    const fromMap = Boolean(missed[0] && missed[0].ident === prev.ident);
    const rest: LegsPoint[] = fromMap ? missed.slice(1) : [...missed];
    const lead = fromMap ? missed[0] : null;
    if (lead?.pre?.length) rest[0] = { ...(rest[0] ?? lead), pre: [...lead.pre, ...(rest[0]?.pre || [])] };
    rest.forEach((p, k) => {
      (p.pre || []).forEach((pre, j) =>
        rows.push({ kind: 'pseudo', key: `m${k}:pre${j}`, ident: pre.ident, text: `${pre.heading ? 'Heading' : 'Course'}${pre.course != null ? ` ${String(norm(pre.course)).padStart(3, '0')}°` : ''}${pre.altFt != null ? ` to ${Math.round(pre.altFt).toLocaleString('en-US')} ft` : ''}`, course: pre.course != null ? norm(pre.course) : null, heading: pre.heading, altFt: pre.altFt, minutes: null, fuelGal: null }),
      );
      const d = distNm(prev, p);
      rows.push({
        kind: 'point',
        key: `m${k}:${p.ident}`,
        index: null,
        ident: p.ident,
        name: p.name || '',
        what: whatOf(p),
        freq: p.freq || null,
        via: 'MISSED',
        course: p.leg?.course != null && p.leg.path !== 'DF' && p.leg.path !== 'TF' ? norm(p.leg.course) : magnetic(trueCourseDeg(prev, p), p.magvar ?? prev.magvar),
        dist: Math.round(d * 10) / 10,
        cumDist: null,
        role: p.leg?.role ?? null,
        arc: p.arc?.turn ?? null,
        restriction: p.limit || '',
      lim: p.lim ?? null,
        restrictionOk: null,
        restrictionNote: null,
        altFt: null,
        iasKt: null,
        minutes: null,
        fuelGal: null,
      });
      if (p.hold) {
        const h = p.hold;
        rows.push({ kind: 'hold', key: `m${k}:hold`, ident: p.ident, course: h.course != null ? norm(h.course) : null, turn: h.turn, legNm: h.legNm, altFt: h.altFt, text: `Hold at ${p.ident}${h.course != null ? `, inbound ${String(norm(h.course)).padStart(3, '0')}°` : ''}, ${h.turn === 'L' ? 'left' : 'right'} turns${h.legNm ? `, ${h.legNm} NM legs` : ''}` });
      }
      prev = p;
    });
  }

  const footer: LegsFooter = {
    dest: dest || points[last].ident,
    minutes: profile ? Math.round(profile.totals.minutes) : null,
    dist: Math.round((profile ? profile.totals.dist : cum) * 10) / 10,
    fuelGal: landing?.remaining ?? null,
  };
  return { rows, footer };
}

/** "RW05.MAREO1.KLYNE" -> "MAREO1.KLYNE" as the FMS labels it (procedure.transition). */
export function procShort(proc: string): string {
  const parts = proc.split('.').filter((p) => !/^RW\d/.test(p));
  return parts.join('.') || proc;
}

/** Restriction in FMS style: "/+3000" style text is kept from the chart; here the speed/alt column. */
export const hhmm = (minutes: number | null | undefined): string => {
  if (minutes == null || !Number.isFinite(minutes)) return '----';
  const m = Math.max(0, Math.round(minutes));
  return `${Math.floor(m / 60)}+${String(m % 60).padStart(2, '0')}`;
};
