// ICAO flight plan (Doc 4444 FPL, 2012 format, items 7-19): check it and write it out.
// Port of the website's modules/map/flightplan/icao.js.
//
// Planning reference only. This writes the message; it does not decide if a flight is legal, and
// nothing here files a plan.
import type { FlightPlanState } from './flightPlan';

/** Item 7-19 fields (see the website's icao.js for what each one means). */
export type IcaoFields = {
  aircraftId?: string;
  /** "V" VFR, "I" IFR, "Y" IFR first, "Z" VFR first. */
  flightRules?: string;
  /** "G" general, "N" non-scheduled, "S" scheduled, "M" military, "X" other. */
  flightType?: string;
  aircraftCount?: number;
  aircraftType?: string;
  /** "L" | "M" | "H" | "J" */
  wake?: string;
  equipment?: string;
  surveillance?: string;
  departure?: string;
  departureText?: string;
  eobt?: Date | string | null;
  speedKt?: number | null;
  levelFt?: number | null;
  route?: string;
  destination?: string;
  destinationText?: string;
  eetMin?: number | null;
  alternates?: string[];
  sts?: string;
  pbn?: string;
  nav?: string;
  com?: string;
  sur?: string;
  opr?: string;
  rmk?: string;
  typ?: string;
  registration?: string;
  enduranceMin?: number | null;
  pob?: number | null;
  radio?: string;
  survival?: string;
  jackets?: string;
  colour?: string;
  remarks19?: string;
  pic?: string;
};

export type IcaoIssue = { field: string; message: string };

const ICAO_LOC = /^[A-Z]{4}$/;
const IDENT = /^[A-Z0-9]{2,7}$/;

const pad = (n: number, w: number): string => String(Math.max(0, Math.round(n))).padStart(w, '0');
const hhmm = (min: number): string => pad(Math.floor(min / 60), 2) + pad(min % 60, 2);
const up = (s: unknown): string => String(s ?? '').trim().toUpperCase();
const clean = (s: unknown): string => up(s).replace(/[()-]/g, ' ').replace(/\s+/g, ' ').trim(); // "(" ")" "-" end items

export function speedText(kt: number): string {
  return `N${pad(kt, 4)}`;
}

// 5500 ft -> A055; 18000 ft and above -> F180; none -> VFR (VFR flights only).
export function levelText(ft: number | null | undefined, rules: string): string {
  if (ft == null || !(ft > 0)) return rules === 'V' ? 'VFR' : '';
  return ft >= 18000 ? `F${pad(ft / 100, 3)}` : `A${pad(ft / 100, 3)}`;
}

const isIcao = (id: unknown): boolean => ICAO_LOC.test(up(id)) && !/\d/.test(up(id));
const locText = (id: unknown): string => (isIcao(id) ? up(id) : 'ZZZZ');

export function dofText(date: Date | string): string {
  const d = date instanceof Date ? date : new Date(date);
  return pad(d.getUTCFullYear() % 100, 2) + pad(d.getUTCMonth() + 1, 2) + pad(d.getUTCDate(), 2);
}

// { errors, warnings }. No errors = can be written.
export function validateIcaoPlan(f: IcaoFields | null | undefined, { now = new Date() }: { now?: Date } = {}): { errors: IcaoIssue[]; warnings: IcaoIssue[] } {
  const errors: IcaoIssue[] = [];
  const warnings: IcaoIssue[] = [];
  const err = (field: string, message: string) => errors.push({ field, message });
  const warn = (field: string, message: string) => warnings.push({ field, message });
  const rules = up(f?.flightRules);

  if (!IDENT.test(up(f?.aircraftId))) err('aircraftId', 'Aircraft ID: 2 to 7 letters or digits, e.g. N12345.');
  if (!['V', 'I', 'Y', 'Z'].includes(rules)) err('flightRules', 'Choose VFR or IFR.');
  if (!['G', 'N', 'S', 'M', 'X'].includes(up(f?.flightType || 'G'))) err('flightType', 'Type of flight: G, N, S, M or X.');
  if (!up(f?.aircraftType)) warn('aircraftType', 'No aircraft type: written as ZZZZ with TYP/ in item 18.');
  else if (!/^[A-Z][A-Z0-9]{1,3}$/.test(up(f?.aircraftType))) err('aircraftType', 'Aircraft type: the ICAO designator, e.g. C172.');
  if (!['L', 'M', 'H', 'J'].includes(up(f?.wake))) err('wake', 'Wake category: L, M, H or J.');
  const eq = up(f?.equipment);
  if (!/^[A-Z0-9]+$/.test(eq)) err('equipment', 'Equipment (10a): letters such as S, G, or N for none.');
  else if (rules !== 'V' && eq === 'N') err('equipment', 'IFR needs navigation equipment, not N.');
  if (!/^[A-Z0-9]+$/.test(up(f?.surveillance))) err('surveillance', 'Surveillance (10b): e.g. C, S, B1, or N for none.');
  if (!up(f?.departure)) err('departure', 'Choose a departure.');
  if (!up(f?.destination)) err('destination', 'Choose a destination.');
  const eobt = f?.eobt instanceof Date ? f.eobt : f?.eobt ? new Date(f.eobt) : null;
  if (!eobt || Number.isNaN(eobt.getTime())) err('eobt', 'Enter the departure time (UTC).');
  else if (eobt < now) warn('eobt', 'The departure time has passed.');
  if (!((f?.speedKt ?? 0) > 0) || (f?.speedKt ?? 0) > 9999) err('speedKt', 'Enter the cruise speed in knots.');
  if (rules !== 'V' && !((f?.levelFt ?? 0) > 0)) err('levelFt', 'IFR needs a cruise altitude.');
  if (rules !== 'V' && !up(f?.route)) err('route', 'IFR needs a route (use DCT for direct).');
  if (!((f?.eetMin ?? 0) > 0)) err('eetMin', 'Total time en route is missing (needs a route and a speed).');
  if (!((f?.enduranceMin ?? 0) > 0)) err('enduranceMin', 'Enter fuel on board as endurance (hours and minutes).');
  if (!((f?.pob ?? 0) > 0)) warn('pob', 'People on board is blank.');
  if (!up(f?.pic)) warn('pic', 'Pilot in command is blank.');
  if (rules === 'I' && !up(f?.alternates?.[0])) warn('alternates', 'No alternate. Check whether this flight needs one.');
  return { errors, warnings };
}

// Item 18 in the order Doc 4444 lists the indicators.
function item18(f: IcaoFields): string {
  const parts: string[] = [];
  const add = (k: string, v: unknown) => {
    if (v) parts.push(`${k}/${clean(v)}`);
  };
  add('STS', f.sts);
  add('PBN', f.pbn);
  add('NAV', f.nav);
  add('COM', f.com);
  add('SUR', f.sur);
  if (!isIcao(f.departure)) add('DEP', f.departureText || f.departure);
  if (!isIcao(f.destination)) add('DEST', f.destinationText || f.destination);
  if (f.eobt) add('DOF', dofText(f.eobt));
  if (up(f.aircraftId) && /^[A-Z]/.test(up(f.aircraftId))) add('REG', f.registration || f.aircraftId);
  if (!up(f.aircraftType)) add('TYP', f.typ || 'UNKNOWN');
  add('OPR', f.opr);
  const alts = (f.alternates || []).map(up).filter(Boolean);
  const altnExtra = [...alts.filter((a) => !isIcao(a)), ...alts.slice(2).filter(isIcao)];
  if (altnExtra.length) add('ALTN', altnExtra.join(' '));
  add('RMK', f.rmk);
  return parts.length ? parts.join(' ') : '0';
}

function item19(f: IcaoFields): string {
  const parts = [`E/${hhmm((f.enduranceMin ?? 0) | 0)}`];
  if ((f.pob ?? 0) > 0) parts.push(`P/${pad(f.pob as number, 3)}`);
  // R/: emergency radio carried (U = UHF 243.0, V = VHF 121.5, E = ELT).
  const radio = ['U', 'V', 'E'].filter((r) => up(f.radio).includes(r)).join('');
  if (radio) parts.push(`R/${radio}`);
  if (f.survival) parts.push(`S/${clean(f.survival)}`);
  if (f.jackets) parts.push(`J/${clean(f.jackets)}`);
  if (f.colour) parts.push(`A/${clean(f.colour)}`);
  if (f.remarks19) parts.push(`N/${clean(f.remarks19)}`);
  if (f.pic) parts.push(`C/${clean(f.pic)}`);
  return parts.join(' ');
}

// The FPL message text, one item per line.
export function buildIcaoFpl(f: IcaoFields): string {
  const rules = up(f.flightRules);
  const count = (f.aircraftCount ?? 1) > 1 ? String(f.aircraftCount) : '';
  const alts = (f.alternates || []).map(up).filter(Boolean).slice(0, 2).map(locText);
  const level = levelText(f.levelFt, rules);
  const route = clean(f.route) || 'DCT';
  const eobt = new Date(f.eobt as Date | string);
  return [
    `(FPL-${up(f.aircraftId)}-${rules}${up(f.flightType || 'G')}`,
    `-${count}${up(f.aircraftType) || 'ZZZZ'}/${up(f.wake)}-${up(f.equipment)}/${up(f.surveillance)}`,
    `-${locText(f.departure)}${pad(eobt.getUTCHours(), 2)}${pad(eobt.getUTCMinutes(), 2)}`,
    `-${speedText(f.speedKt ?? 0)}${level} ${route}`,
    `-${locText(f.destination)}${hhmm(Math.round(f.eetMin ?? 0))}${alts.length ? ' ' + alts.join(' ') : ''}`,
    `-${item18(f)}`,
    `-${item19(f)})`,
  ].join('\n');
}

// The map's plan + the details form + the engine's result -> the object above.
// Route: what the pilot typed, without the departure and destination themselves.
export function fplFromPlan(
  plan: Partial<Pick<FlightPlanState, 'waypoints' | 'route' | 'alternates' | 'aircraft' | 'cruiseAltFt'>> & { from?: { ident: string } | null; to?: { ident: string } | null },
  details: Partial<IcaoFields> = {},
  result: { totals?: { minutes?: number | null } } | null = null,
): IcaoFields {
  const from = plan?.from?.ident || plan?.waypoints?.[0]?.ident || '';
  const to = plan?.to?.ident || plan?.waypoints?.at(-1)?.ident || '';
  const words = String(plan?.route || '')
    .split(/\s+/)
    .filter(Boolean)
    .filter((w, i, all) => !((i === 0 && w === from) || (i === all.length - 1 && w === to)));
  return {
    flightType: 'G',
    aircraftCount: 1,
    ...details,
    departure: from,
    destination: to,
    route: words.join(' ') || 'DCT',
    speedKt: details.speedKt ?? plan?.aircraft?.tas ?? null,
    levelFt: details.levelFt ?? plan?.cruiseAltFt ?? null,
    eetMin: details.eetMin ?? (result?.totals?.minutes != null ? Math.round(result.totals.minutes) : null),
    alternates: details.alternates ?? (plan?.alternates || []).map((a) => a.ident),
  };
}
