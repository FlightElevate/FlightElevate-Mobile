// FAA Chart Supplement pages and airport services for the airport screen, from
// our backend, which loads each 56-day supplement edition once and answers from
// its own copy (it never asks the FAA per airport).
// The Airport info and FBOs tabs both use it, so one request serves both.
import { api } from '@/modules/core/api';

export type SupplementPage = {
  name: string;
  url: string;
  /** True for a page that only matters if the entry continues onto it. */
  following?: boolean;
};

export type SupplementAttendance = { months?: string | null; days?: string | null; hours?: string | null };

export type SupplementContact = { role: string; name?: string | null; phone?: string | null; address?: string | null };

export type SupplementRemark = { topic: string; text: string };

export type SupplementServices = {
  /** e.g. ["100LL", "JET A"] */
  fuel?: string[] | null;
  contract_fuel?: boolean | null;
  airframe_repair?: string | boolean | null;
  powerplant_repair?: string | boolean | null;
  /** Pressure, e.g. "HIGH". */
  oxygen_bottled?: string | null;
  oxygen_bulk?: string | null;
  /** e.g. ["Tiedown", "Hangar"] */
  storage?: string[] | null;
  /** Anything but null/undefined means the FAA says something about it. */
  landing_fee?: string | boolean | null;
  customs?: boolean | string | null;
  tower?: boolean | string | null;
  lighting?: string | string[] | null;
  beacon?: string | null;
  /** e.g. ["Avionics", "Deicing"] */
  other?: string[] | null;
  attendance?: SupplementAttendance[] | null;
  contacts?: SupplementContact[] | null;
  /** Free text per topic: "Fees", "Hours", "Customs", ... */
  remarks?: SupplementRemark[] | null;
};

export type SupplementAirport = {
  faa_id?: string;
  icao_id?: string | null;
  name?: string;
  /** Edition date. */
  edition: string;
  next_edition: string;
  pages: SupplementPage[];
  services?: SupplementServices | null;
};

export type Supplement = {
  available: boolean;
  /** e.g. "not_loaded" when the server has no edition yet. */
  reason?: string | null;
  /** True when a newer edition is out but not loaded yet. */
  expired?: boolean;
  airport?: SupplementAirport | null;
};

const cache = new Map<string, Promise<Supplement>>();

export function loadSupplement(id: string | null | undefined): Promise<Supplement> {
  const key = String(id || '').toUpperCase();
  let p = cache.get(key);
  if (!p) {
    p = api<Supplement>(`/airports/${encodeURIComponent(key)}/supplement`).then((res) => res.data);
    p.catch(() => cache.delete(key)); // let Retry ask again
    cache.set(key, p);
  }
  return p;
}

// "Daily 0600-2000", "MAY-OCT: Mon-Fri 0800-1700", "24 hours"
export function attendanceWords(a: SupplementAttendance): string {
  const up = (s: string | null | undefined): string => String(s || '').trim().toUpperCase();
  const months = up(a.months);
  const days = up(a.days);
  const hours = up(a.hours);
  const dayWords = !days || days === 'ALL' ? 'Daily' : days.replace(/\b([A-Z])([A-Z]{2})\b/g, (_, f: string, r: string) => f + r.toLowerCase());
  const hourWords = !hours || hours === 'ALL' ? '24 hours' : hours;
  const text = dayWords === 'Daily' && hourWords === '24 hours' ? '24 hours' : `${dayWords} ${hourWords}`;
  return months && months !== 'ALL' ? `${months}: ${text}` : text;
}
