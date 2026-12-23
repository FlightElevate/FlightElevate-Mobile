// FAA Chart Supplement pages and airport services for the airport screen, from
// our backend, which loads each 56-day supplement edition once and answers from
// its own copy (it never asks the FAA per airport).
// The Airport info and FBOs tabs both use it, so one request serves both. The last answer for each
// airport is kept on the phone, so its frequencies and services can be read without signal.
import { api } from '@/modules/core/api';
import { readJson, writeJson } from '@/modules/core/storage';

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

type CommsHours = { name?: string | null; hours?: string | null; phone?: string | null };

/** FAA communications (backend AirportDetails, AirportFrequencies). */
export type SupplementComms = {
  /** The FAA's frequency list; the only one for US airports. */
  frequencies?: { type: string; description: string | null; mhz: number }[] | null;
  tower?: { call?: string | null; type?: string | null; hours?: string | null } | null;
  atis?: CommsHours[] | null;
  awos?: { type?: string | null; phone?: string | null; phone2?: string | null }[] | null;
  approach?: { call: string; provider?: string | null; hours?: string | null } | null;
  departure?: string | null;
  artcc?: string | null;
  fss?: { id?: string | null; name?: string | null; phone?: string | null } | null;
  notam_id?: string | null;
  nearby_center?: { name: string; center: string; distance_nm: number; direction: string; frequencies: { mhz: number; band?: string | null }[] }[] | null;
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
  details?: { comms?: SupplementComms | null } | null;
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
    const saveKey = `fe_supplement_${key}`;
    p = api<Supplement>(`/airports/${encodeURIComponent(key)}/supplement`).then(
      (res) => {
        if (res.data?.available) void writeJson(saveKey, res.data);
        return res.data;
      },
      async (e) => {
        cache.delete(key); // ask again next time
        const saved = await readJson<Supplement | null>(saveKey, null);
        if (!saved?.airport) throw e;
        const next = Date.parse(saved.airport.next_edition);
        return { ...saved, expired: saved.expired || (Number.isFinite(next) && Date.now() >= next) };
      },
    );
    p.catch(() => {});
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
