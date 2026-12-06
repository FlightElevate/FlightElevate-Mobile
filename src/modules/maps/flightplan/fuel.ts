// Fuel & Weights: the shared calculator. Plain maths, no map or React (port of the website's
// modules/map/flightplan/fuel.js, so the app and the website show the same numbers).
//
//   fuel log      fuel used and remaining at takeoff, TOC, each waypoint, TOD and landing;
//   fuel summary  taxi + trip + alternate + reserve = required, against fuel on board (FOB);
//   weights       Part 91 only: ZFW, ramp weight, PTOW, landing weight against the limits.
//
// Fuel quantities are kept in US gallons; pounds = gallons x density of the fuel type.
// Weights are in pounds. Planning reference only, not a dispatch release. Very approximate.
import type { WbLoad } from './aircraft';
import type { Profile } from './profile';

export type FuelTypeId = 'avgas' | 'jeta';
export type OperationId = 'part91' | 'school' | 'part135';
export type ReserveRuleId = 'vfrDay' | 'vfrNight' | 'ifr' | 'company';

export const FUEL_TYPES: Record<FuelTypeId, { label: string; lbPerGal: number; unit: 'gal' | 'lb' }> = {
  avgas: { label: 'Avgas', lbPerGal: 6.0, unit: 'gal' },
  jeta: { label: 'Jet A', lbPerGal: 6.7, unit: 'lb' },
};

export const OPERATIONS: Record<OperationId, { label: string }> = {
  part91: { label: 'Part 91' },
  school: { label: 'Flight school' },
  part135: { label: 'Part 135' },
};

// Fuel required after landing. 14 CFR 91.151 / 135.209 (VFR), 91.167 / 135.223 (IFR).
export const RESERVE_RULES: Record<ReserveRuleId, { label: string; minutes: number | null; alternate?: boolean; note: string }> = {
  vfrDay: { label: 'VFR day', minutes: 30, note: '30 min at cruise flow (91.151 / 135.209)' },
  vfrNight: { label: 'VFR night', minutes: 45, note: '45 min at cruise flow (91.151 / 135.209)' },
  ifr: { label: 'IFR', minutes: 45, alternate: true, note: 'Alternate + 45 min at cruise flow (91.167 / 135.223)' },
  company: { label: 'Company', minutes: null, note: "Operator's own minutes" },
};

/** The saved fuel inputs (FlightPlanState.fuel); anything missing takes a default. */
export type FuelInputsRaw = {
  operation?: string;
  fuelType?: string;
  fobGal?: number | null;
  capacityGal?: number | null;
  taxiMode?: string;
  taxiMinutes?: number | null;
  taxiGph?: number | null;
  taxiGal?: number | null;
  reserveRule?: string;
  companyMinutes?: number | null;
  alternateGal?: number | null;
  emptyLb?: number | null;
  peopleLb?: number | null;
  bagsLb?: number | null;
  mtowLb?: number | null;
  mlwLb?: number | null;
  mzfwLb?: number | null;
  maxRampLb?: number | null;
  /** Weight and balance load on a school aircraft's profile (aircraft.ts). */
  wb?: WbLoad;
  /** Planned fuel at landing, kept when the plan is saved: the next flight's FOB suggestion. */
  landingGal?: number | null;
};

export type FuelInputs = {
  operation: OperationId;
  fuelType: FuelTypeId;
  lbPerGal: number;
  unit: 'gal' | 'lb';
  fobGal: number | null;
  capacityGal: number | null;
  taxiMode: 'minutes' | 'amount';
  taxiMinutes: number;
  taxiGph: number | null;
  taxiGal: number;
  reserveRule: ReserveRuleId;
  companyMinutes: number | null;
  alternateGal: number;
  emptyLb: number | null;
  peopleLb: number;
  bagsLb: number;
  mtowLb: number | null;
  mlwLb: number | null;
  mzfwLb: number | null;
  maxRampLb: number | null;
};

const pos = (v: unknown): number | null => (Number(v) > 0 ? Number(v) : null);
const num0 = (v: unknown): number => (Number(v) > 0 ? Number(v) : 0);
const isKey = <T extends string>(o: Record<T, unknown>, k: unknown): k is T => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);

// The flight plan's saved fuel inputs with defaults filled in.
export function fuelInputsOf(f: FuelInputsRaw = {}): FuelInputs {
  const fuelType: FuelTypeId = isKey(FUEL_TYPES, f.fuelType) ? f.fuelType : 'avgas';
  const reserveRule: ReserveRuleId = isKey(RESERVE_RULES, f.reserveRule) ? f.reserveRule : 'vfrDay';
  return {
    operation: isKey(OPERATIONS, f.operation) ? f.operation : 'part91',
    fuelType,
    lbPerGal: FUEL_TYPES[fuelType].lbPerGal,
    unit: FUEL_TYPES[fuelType].unit,
    fobGal: pos(f.fobGal),
    capacityGal: pos(f.capacityGal),
    // Taxi fuel: typed as minutes x taxi flow, or as an amount.
    taxiMode: f.taxiMode === 'amount' ? 'amount' : 'minutes',
    taxiMinutes: f.taxiMinutes == null ? 10 : num0(f.taxiMinutes),
    taxiGph: pos(f.taxiGph),
    taxiGal: num0(f.taxiGal),
    reserveRule,
    companyMinutes: pos(f.companyMinutes),
    alternateGal: num0(f.alternateGal),
    emptyLb: pos(f.emptyLb),
    peopleLb: num0(f.peopleLb),
    bagsLb: num0(f.bagsLb),
    mtowLb: pos(f.mtowLb),
    mlwLb: pos(f.mlwLb),
    mzfwLb: pos(f.mzfwLb),
    maxRampLb: pos(f.maxRampLb),
  };
}

// Taxi fuel in gallons. Taxi flow defaults to half the cruise flow.
export function taxiFuelGal(inputs: FuelInputs, cruiseGph: number | null): number {
  if (inputs.taxiMode === 'amount') return inputs.taxiGal;
  const flow = inputs.taxiGph || (cruiseGph && cruiseGph > 0 ? cruiseGph / 2 : null);
  return flow ? (inputs.taxiMinutes * flow) / 60 : 0;
}

// Minutes, fuel burned and so on at a distance along the flight (between track steps).
function stateAt(profile: Profile, dist: number) {
  const tr = profile.track;
  let i = 1;
  while (i < tr.length - 1 && tr[i].dist < dist) i++;
  const a = tr[i - 1];
  const b = tr[i] || a;
  const f = b.dist > a.dist ? Math.min(1, Math.max(0, (dist - a.dist) / (b.dist - a.dist))) : 1;
  const fuel = a.fuel == null || b.fuel == null ? null : a.fuel + (b.fuel - a.fuel) * f;
  return { dist, minutes: a.minutes + (b.minutes - a.minutes) * f, fuel };
}

export type FuelLogRow = {
  label: string;
  kind: 'start' | 'takeoff' | 'toc' | 'point' | 'tod' | 'landing';
  dist: number;
  minutes: number | null;
  /** Gallons used so far (with taxi); null without fuel flows. */
  used: number | null;
  /** Gallons left; null without FOB. */
  remaining: number | null;
};

/**
 * Fuel log: fuel used and remaining at engine start, takeoff, top of climb, each waypoint, top of
 * descent and landing, in the order flown. TOC is where pilots cross-check the gauges.
 */
export function fuelLog(profile: Profile | null | undefined, { names = [], fobGal = null, taxiGal = 0 }: { names?: string[]; fobGal?: number | null; taxiGal?: number } = {}): FuelLogRow[] {
  if (!profile) return [];
  const taxi = num0(taxiGal);
  const fob = pos(fobGal);
  const last = profile.pointDist.length - 1;
  const marks: { label: string; kind: FuelLogRow['kind']; dist: number }[] = [];
  profile.pointDist.forEach((d, i) => {
    if (i > 0 && i < last) marks.push({ label: names[i] || `Point ${i}`, kind: 'point', dist: d });
  });
  if (profile.reachedCruise && profile.tocDist > 0) marks.push({ label: 'TOC', kind: 'toc', dist: profile.tocDist });
  if (profile.todDist != null) marks.push({ label: 'TOD', kind: 'tod', dist: profile.todDist });
  marks.sort((a, b) => a.dist - b.dist || (a.kind === 'toc' ? -1 : 1));
  const row = (label: string, kind: FuelLogRow['kind'], st: { dist: number; minutes: number | null; fuel: number | null }): FuelLogRow => {
    const used = st.fuel == null ? null : st.fuel + taxi;
    return { label, kind, dist: st.dist, minutes: st.minutes, used, remaining: fob != null && used != null ? fob - used : null };
  };
  return [
    { label: names[0] || 'Departure', kind: 'start', dist: 0, minutes: 0, used: 0, remaining: fob },
    ...(taxi > 0 ? [row('Takeoff', 'takeoff', { dist: 0, minutes: 0, fuel: 0 })] : []),
    ...marks.map((m) => row(m.label, m.kind, stateAt(profile, m.dist))),
    row(names[last] || 'Landing', 'landing', stateAt(profile, profile.totals.dist)),
  ];
}

export type FuelSummary = {
  taxi: number;
  trip: number | null;
  alternate: number;
  reserve: number | null;
  reserveMinutes: number;
  required: number | null;
  fob: number | null;
  extra: number | null;
  landing: number | null;
  /** Minutes left at landing at cruise flow. */
  enduranceMinutes: number | null;
  overCapacity: boolean;
};

/** Fuel summary, gallons. Values that need a fuel flow or FOB are null without them. */
export function fuelSummary(profile: Profile | null | undefined, inputs: FuelInputs, cruiseGph: number | null): FuelSummary {
  const taxi = taxiFuelGal(inputs, cruiseGph);
  const trip = profile?.totals?.fuel ?? null;
  const rule = RESERVE_RULES[inputs.reserveRule];
  const reserveMinutes = inputs.reserveRule === 'company' ? inputs.companyMinutes || 0 : rule.minutes || 0;
  const reserve = cruiseGph && cruiseGph > 0 ? (reserveMinutes * cruiseGph) / 60 : null;
  const alternate = rule.alternate ? inputs.alternateGal : 0;
  const required = trip != null && reserve != null ? taxi + trip + alternate + reserve : null;
  const fob = inputs.fobGal;
  const landing = fob != null && trip != null ? fob - taxi - trip : null;
  return {
    taxi,
    trip,
    alternate,
    reserve,
    reserveMinutes,
    required,
    fob,
    extra: fob != null && required != null ? fob - required : null,
    landing,
    enduranceMinutes: landing != null && cruiseGph && cruiseGph > 0 ? (landing / cruiseGph) * 60 : null,
    overCapacity: fob != null && inputs.capacityGal != null && fob > inputs.capacityGal,
  };
}

export type LimitStatus = 'ok' | 'amber' | 'red' | null;

// "ok" | "amber" (within 10% under the limit) | "red" (over) | null (no limit).
export function limitStatus(value: number | null | undefined, limit: number | null | undefined): LimitStatus {
  if (value == null || !(limit != null && limit > 0)) return null;
  if (value > limit) return 'red';
  return value > limit * 0.9 ? 'amber' : 'ok';
}

export type WeightRow = { id: 'zfw' | 'ramp' | 'ptow' | 'landing'; label: string; lb: number | null; limit: number | null; limitLabel: string; status: LimitStatus };

/** Part 91 weight ladder, lb. Null without an empty weight. */
export function weightLadder(inputs: FuelInputs, summary: FuelSummary): WeightRow[] | null {
  if (inputs.emptyLb == null) return null;
  const lb = (g: number | null) => (g == null ? null : g * inputs.lbPerGal);
  const zfw = inputs.emptyLb + inputs.peopleLb + inputs.bagsLb;
  const fobLb = lb(inputs.fobGal);
  const ramp = fobLb != null ? zfw + fobLb : null;
  const taxiLb = lb(summary.taxi) ?? 0;
  const ptow = ramp != null ? ramp - taxiLb : null;
  const tripLb = lb(summary.trip);
  const landing = ptow != null && tripLb != null ? ptow - tripLb : null;
  const step = (id: WeightRow['id'], label: string, value: number | null, limit: number | null, limitLabel: string): WeightRow => ({ id, label, lb: value, limit, limitLabel, status: limitStatus(value, limit) });
  return [
    step('zfw', 'Zero fuel weight (ZFW)', zfw, inputs.mzfwLb, 'MZFW'),
    step('ramp', 'Ramp weight', ramp, inputs.maxRampLb, 'Max ramp'),
    step('ptow', 'Planned takeoff weight (PTOW)', ptow, inputs.mtowLb, 'MTOW'),
    step('landing', 'Landing weight', landing, inputs.mlwLb, 'MLW'),
  ];
}

export type FuelWarning = { level: 'red' | 'amber'; text: string };

/** Warnings for the screen. The screen warns, it never blocks. */
export function fuelWarnings(log: FuelLogRow[], summary: FuelSummary, weights: WeightRow[] | null | undefined): FuelWarning[] {
  const out: FuelWarning[] = [];
  if (log.some((r) => r.remaining != null && r.remaining < 0)) out.push({ level: 'red', text: 'Fuel runs out before landing.' });
  else if (summary.extra != null && summary.extra < 0) out.push({ level: 'red', text: `Below the reserve at landing: ${Math.abs(summary.extra).toFixed(1)} gal short of the fuel required.` });
  if (summary.overCapacity) out.push({ level: 'amber', text: 'Fuel on board is more than the usable capacity.' });
  for (const w of weights || []) {
    if (w.status === 'red' && w.lb != null && w.limit != null) out.push({ level: 'red', text: `${w.label} is over ${w.limitLabel} by ${Math.round(w.lb - w.limit)} lb.` });
    else if (w.status === 'amber') out.push({ level: 'amber', text: `${w.label} is within 10% of ${w.limitLabel}.` });
  }
  return out;
}
