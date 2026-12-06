// The aircraft a plan is for, picked from the pilot's aircraft, and the plan's weight and balance
// on that aircraft's profile. Port of the website's modules/map/flightplan/aircraft.js.
//
//   school    the flight school's aircraft (GET /aircraft). Its weight and balance profile belongs
//             to the school (GET /weight-balance/aircraft/{id}/profile) and the load is calculated
//             on the server (POST /weight-balance/aircraft/{id}/preview, nothing saved).
//   personal  the pilot's own aircraft (GET /pilot-aircraft): cruise speed, fuel flow and usable
//             fuel fill the plan.
//
// plan.aircraft.ref remembers the pick, plan.aircraft.registration is the aircraft ID (picked or
// typed), plan.fuel.wb the load. FOB is entered by the pilot every flight: the last plan's landing
// fuel (plan.fuel.landingGal) is only offered.

export const LITRES_PER_GAL = 3.785411784;

export type AircraftRef = { kind: 'school' | 'personal'; id: number; registration: string; label: string; organizationId: number | null };
export type PilotPerf = {
  climb_tas?: number | null;
  climb_fpm?: number | null;
  climb_gph?: number | null;
  descent_tas?: number | null;
  descent_fpm?: number | null;
  descent_gph?: number | null;
  cruise_table?: { alt_ft: number; tas: number; gph?: number | null }[];
};
export type AircraftPick = AircraftRef & { status?: string; tas?: number | null; fuelBurnGph?: number | null; capacityGal?: number | null; performance?: PilotPerf | null; hasWeightBalance?: boolean };
export type WbLoad = { envelopeKey?: string; stations?: Record<string, string | number | null>; labels?: Record<string, string> };

/** The parts of a weight and balance profile revision the planner reads. */
export type WbStation = { key: string; name: string; type: 'seat' | 'baggage' | 'other' | 'fuel'; max_weight?: number | null; max_quantity?: number | null };
export type WbRevision = {
  revision_no: number;
  status: string;
  weight_unit: string;
  arm_unit: string;
  empty_weight?: number | null;
  limits?: { max_ramp?: number | null; max_takeoff?: number | null; max_landing?: number | null; max_zero_fuel?: number | null };
  fuel?: { unit?: string; weight_per_unit?: number | null };
  stations: WbStation[];
  envelopes: { key: string; name: string; stations_must_be_empty?: string[] }[];
};
export type FuelGal = { fob?: number | null; taxi?: number | null; trip?: number | null };
export type WbBody = { envelope_key: string; load: { stations: Record<string, number>; fuel: Record<string, { quantity: number; taxi: number; trip: number }> }; labels: Record<string, string> };

const pos = (v: unknown): number | null => (Number(v) > 0 ? Number(v) : null);
const text = (v: unknown): string => (v == null ? '' : String(v).trim());

/** A school aircraft from GET /aircraft -> a pick. */
export function schoolPick(ac: { id: number; name?: string | null; model?: string | null; registration?: string | null; serial_number?: string | null; status?: string | null; organization?: { id: number } | null }): AircraftPick {
  const registration = text(ac?.registration || ac?.serial_number).toUpperCase();
  return {
    kind: 'school',
    id: Number(ac?.id),
    registration,
    label: [registration || text(ac?.name), text(ac?.model)].filter(Boolean).join(' · '),
    organizationId: ac?.organization?.id ?? null,
    status: text(ac?.status),
  };
}

/** The pilot's own aircraft from GET /pilot-aircraft -> a pick. */
export function personalPick(pa: { id: number; registration?: string | null; make?: string | null; model?: string | null; cruise_speed_kts?: number | null; fuel_burn_gph?: number | null; fuel_capacity_gal?: number | null; performance?: PilotPerf | null; has_weight_balance?: boolean }): AircraftPick {
  const registration = text(pa?.registration).toUpperCase();
  return {
    kind: 'personal',
    id: Number(pa?.id),
    registration,
    label: [registration, [text(pa?.make), text(pa?.model)].filter(Boolean).join(' ')].filter(Boolean).join(' · '),
    organizationId: null,
    tas: pos(pa?.cruise_speed_kts),
    fuelBurnGph: pos(pa?.fuel_burn_gph),
    capacityGal: pos(pa?.fuel_capacity_gal),
    performance: pa?.performance || null,
    hasWeightBalance: Boolean(pa?.has_weight_balance),
  };
}

/**
 * The pilot's saved performance (My aircraft) as the plan's aircraft fields (profile.ts): climb /
 * descent speed, rate and fuel flow, and the POH cruise table. Only the numbers that are set.
 */
export function performanceFields(perf: PilotPerf | null | undefined): Record<string, unknown> {
  if (!perf) return {};
  const out: Record<string, unknown> = {};
  const map: [keyof PilotPerf, string][] = [
    ['climb_tas', 'climbTas'],
    ['climb_fpm', 'climbFpm'],
    ['climb_gph', 'climbGph'],
    ['descent_tas', 'descentTas'],
    ['descent_fpm', 'descentFpm'],
    ['descent_gph', 'descentGph'],
  ];
  for (const [k, field] of map) {
    const v = pos(perf[k]);
    if (v) out[field] = v;
  }
  const rows = (perf.cruise_table || [])
    .filter((r) => pos(r?.tas) && Number.isFinite(Number(r?.alt_ft)))
    .map((r) => ({ altFt: Number(r.alt_ft), tas: Number(r.tas), gph: pos(r.gph) }))
    .sort((a, b) => a.altFt - b.altFt);
  if (rows.length) out.cruiseTable = rows;
  return out;
}

export const pickKey = (p: { kind: string; id: number } | null | undefined): string => (p ? `${p.kind}:${p.id}` : '');

type PlanLike = { id?: string; aircraft?: { ref?: AircraftRef | null; registration?: string | null; [k: string]: unknown }; fuel?: { wb?: WbLoad; landingGal?: number | null; [k: string]: unknown } };

/**
 * The plan change for picking an aircraft (null = none). A personal aircraft's speed, fuel flow and
 * usable fuel replace the plan's; a school aircraft keeps the numbers typed and sets the operation.
 * The weight and balance load starts again, since another aircraft has other stations.
 */
export function aircraftPatch<P extends PlanLike>(plan: P, pick: AircraftPick | null): { aircraft: NonNullable<P['aircraft']>; fuel: NonNullable<P['fuel']> } {
  const aircraft = { ...(plan?.aircraft || {}) } as Record<string, unknown>;
  const fuel = { ...(plan?.fuel || {}) } as Record<string, unknown>;
  delete fuel.wb;
  if (!pick) {
    delete aircraft.ref;
  } else {
    aircraft.ref = { kind: pick.kind, id: pick.id, registration: pick.registration, label: pick.label, organizationId: pick.organizationId ?? null };
    if (pick.registration) aircraft.registration = pick.registration;
    if (pick.kind === 'personal') {
      if (pick.tas) aircraft.tas = pick.tas;
      if (pick.fuelBurnGph) aircraft.fuelBurnGph = pick.fuelBurnGph;
      if (pick.capacityGal) fuel.capacityGal = pick.capacityGal;
      Object.assign(aircraft, performanceFields(pick.performance));
    }
    if (pick.kind === 'school') fuel.operation = 'school';
  }
  return { aircraft, fuel } as { aircraft: NonNullable<P['aircraft']>; fuel: NonNullable<P['fuel']> };
}

/** The ids the server keeps a saved plan's aircraft by. */
export function serverAircraftIds(plan: PlanLike): { aircraftId: number | null; pilotAircraftId: number | null } {
  const ref = plan?.aircraft?.ref;
  return { aircraftId: ref?.kind === 'school' ? ref.id : null, pilotAircraftId: ref?.kind === 'personal' ? ref.id : null };
}

/** The plan's fuel (gallons) in the profile's fuel stations, in its unit, shared by tank size. */
export function wbFuel(revision: Pick<WbRevision, 'stations' | 'fuel'> | null | undefined, fuelGal: FuelGal = {}): WbBody['load']['fuel'] {
  const tanks = (revision?.stations || []).filter((s) => s.type === 'fuel');
  if (!tanks.length) return {};
  const perGal = revision?.fuel?.unit === 'L' ? LITRES_PER_GAL : 1;
  const caps = tanks.map((t) => pos(t.max_quantity));
  const allKnown = caps.every(Boolean);
  const total = allKnown ? caps.reduce<number>((a, b) => a + (b ?? 0), 0) : tanks.length;
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const out: WbBody['load']['fuel'] = {};
  tanks.forEach((t, i) => {
    const share = (allKnown ? (caps[i] as number) : 1) / total;
    const part = (g: number | null | undefined) => r1(Math.max(0, Number(g) || 0) * perGal * share);
    out[t.key] = { quantity: part(fuelGal.fob), taxi: part(fuelGal.taxi), trip: part(fuelGal.trip) };
  });
  return out;
}

/** The preview request body: the people and bags typed, the fuel from the plan. */
export function wbBody(revision: WbRevision, wb: WbLoad = {}, fuelGal: FuelGal = {}): WbBody {
  const keys = new Set((revision?.stations || []).filter((s) => s.type !== 'fuel').map((s) => s.key));
  const stations: Record<string, number> = {};
  for (const [k, v] of Object.entries(wb.stations || {})) {
    const n = Number(v);
    if (keys.has(k) && v != null && String(v).trim() !== '' && Number.isFinite(n) && n >= 0) stations[k] = n;
  }
  const labels: Record<string, string> = {};
  for (const [k, v] of Object.entries(wb.labels || {})) if (keys.has(k) && text(v)) labels[k] = text(v);
  const envelopes = revision?.envelopes || [];
  const envelopeKey = envelopes.some((e) => e.key === wb.envelopeKey) ? (wb.envelopeKey as string) : envelopes[0]?.key || '';
  return { envelope_key: envelopeKey, load: { stations, fuel: wbFuel(revision, fuelGal) }, labels };
}

/**
 * Fuel the last saved plan for this same aircraft expected to land with, offered as a FOB
 * suggestion. Matched by the pick or by the aircraft ID; null without an aircraft.
 */
export function lastFlightFuel(flights: { id: string; name?: string; savedAt?: string; plan?: PlanLike }[] | null | undefined, plan: PlanLike): { gal: number; name: string; savedAt: string | null; registration: string } | null {
  const ref = plan?.aircraft?.ref || null;
  const reg = text(ref?.registration || plan?.aircraft?.registration).toUpperCase();
  if (!ref && !reg) return null;
  const regOf = (a: PlanLike['aircraft']) => text(a?.ref?.registration || a?.registration).toUpperCase();
  const same = (a: PlanLike['aircraft']) => Boolean((ref && a?.ref && a.ref.kind === ref.kind && a.ref.id === ref.id) || (reg && regOf(a) === reg));
  const list = (flights || [])
    .filter((f) => f?.plan && f.id !== plan.id && f.plan.id !== plan.id && same(f.plan.aircraft) && pos(f.plan.fuel?.landingGal))
    .sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')));
  const f = list[0];
  return f ? { gal: Number(f.plan!.fuel!.landingGal), name: f.name || '', savedAt: f.savedAt || null, registration: reg } : null;
}
