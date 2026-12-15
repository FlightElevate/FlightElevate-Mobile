import { hours } from './api';
import type { LogbookEntry } from './types';

/**
 * What a logbook card shows besides date, aircraft, total and route: every field the pilot
 * filled in, so the card matches the paper-style (PDF) logbook. Empty and zero fields are left out.
 * Order follows the paper logbook columns.
 */
const HOUR_LABELS: [key: string, label: string][] = [
  ['asel_hours', 'SEL'],
  ['ases_hours', 'SES'],
  ['amel_hours', 'MEL'],
  ['ames_hours', 'MES'],
  ['helicopter_hours', 'Helo'],
  ['glider_hours', 'Glider'],
  ['turbine_hours', 'Turbine'],
  ['tailwheel_hours', 'Tailwheel'],
  ['night_hours', 'Night'],
  ['actual_instrument_hours', 'Actual inst'],
  ['simulated_instrument_hours', 'Hood'],
  ['flight_simulator_hours', 'Sim'],
  ['cross_country_hours', 'XC'],
  ['solo_hours', 'Solo'],
  ['pic_hours', 'PIC'],
  ['sic_hours', 'SIC'],
  ['dual_hours', 'Dual rcvd'],
  ['dual_given_hours', 'Dual given'],
];

const field = (e: LogbookEntry, key: string) => (e as unknown as Record<string, unknown>)[key];
const count = (e: LogbookEntry, key: string) => Number(field(e, key) ?? 0) || 0;

const dayNight = (day: number, night: number) =>
  [day > 0 ? `${day} day` : null, night > 0 ? `${night} night` : null].filter(Boolean).join(', ');

export function cardFields(e: LogbookEntry): string[] {
  const out: string[] = [];
  for (const [key, label] of HOUR_LABELS) {
    const v = hours(field(e, key) as number | string | null);
    if (v > 0) out.push(`${label} ${v.toFixed(1)}`);
  }
  const takeoffs = dayNight(count(e, 'takeoffs_day'), count(e, 'takeoffs_night'));
  if (takeoffs) out.push(`T/O ${takeoffs}`);
  const landings = dayNight(count(e, 'landings_day'), count(e, 'landings_night'));
  if (landings) out.push(`Ldg ${landings}`);
  const types = field(e, 'approach_type');
  const typeText = Array.isArray(types) ? types.join(' ') : String(types ?? '');
  const approaches = count(e, 'approach_count');
  if (approaches > 0 || typeText) out.push(`Appr ${approaches || ''}${typeText ? ` ${typeText}` : ''}`.trim());
  return out;
}
