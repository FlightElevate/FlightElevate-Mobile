// TAF reader for the airport screen's Weather tab: splits a TAF into its
// change groups (base, FM, BECMG, TEMPO, PROB), works out each group's
// times and flight category, and builds the decoded timeline shown under
// the raw text. Plus plain-English weather codes and the airport's time
// zone, which the METAR view uses too.
import { categoryFrom, decodeMetar, type DecodedMetar, type FlightCategory, type MetarCloud, type MetarWind } from './metar';

/* ---------- Weather codes in words ---------- */

const DESCRIPTOR: Record<string, string> = { MI: 'shallow', PR: 'partial', BC: 'patches of', DR: 'low drifting', BL: 'blowing', SH: 'showers', TS: 'thunderstorm', FZ: 'freezing' };
const PHENOMENON: Record<string, string> = {
  DZ: 'drizzle', RA: 'rain', SN: 'snow', SG: 'snow grains', IC: 'ice crystals', PL: 'ice pellets', GR: 'hail', GS: 'small hail',
  UP: 'unknown precipitation', BR: 'mist', FG: 'fog', FU: 'smoke', VA: 'volcanic ash', DU: 'dust', SA: 'sand', HZ: 'haze',
  PY: 'spray', PO: 'dust whirls', SQ: 'squalls', FC: 'funnel cloud', SS: 'sandstorm', DS: 'duststorm',
};
const cap = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s);

// "VCSH" -> "Showers in vicinity", "-SHRA" -> "Light rain showers", "+TSRA" -> "Heavy thunderstorm with rain".
export function weatherWords(code: string | null | undefined): string {
  if (!code) return '';
  if (code === 'NSW') return 'No significant weather';
  const m = String(code).match(/^(-|\+|VC)?((?:MI|PR|BC|DR|BL|SH|TS|FZ)?)((?:[A-Z]{2})*)$/);
  if (!m) return code;
  const [, lead, desc, rest] = m;
  const phen = (rest.match(/.{2}/g) || []).map((p) => PHENOMENON[p] || p).join(' and ');
  let text: string;
  if (desc === 'SH') text = phen ? `${phen} showers` : 'showers';
  else if (desc === 'TS') text = phen ? `thunderstorm with ${phen}` : 'thunderstorm';
  else text = [DESCRIPTOR[desc], phen].filter(Boolean).join(' ');
  if (lead === '-') text = `light ${text}`;
  if (lead === '+') text = `heavy ${text}`;
  if (lead === 'VC') text = `${text} in vicinity`;
  return cap(text);
}

/* ---------- Pieces in the reference screen's wording ---------- */

const COVER: Record<string, string> = { FEW: 'Few', SCT: 'Scattered', BKN: 'Broken', OVC: 'Overcast', VV: 'Vertical visibility' };

export const windWords = (w: Pick<MetarWind, 'dir' | 'speed' | 'gust' | 'variable'> | null | undefined): string => {
  if (!w) return '';
  if (w.speed === 0) return 'Calm';
  const dir = w.variable ? 'Variable' : `${String(w.dir).padStart(3, '0')}°`;
  return `${dir} at ${w.speed} kts${w.gust ? `, gusts ${w.gust}` : ''}`;
};

export const visibilityWords = (tokens: string[] | null | undefined): string => {
  for (const t of tokens || []) {
    if (t === 'CAVOK') return '10+ km (CAVOK)';
    const m = t.match(/^(P|M)?(\d+(?:\/\d+)?)SM$/);
    if (m) return `${m[1] === 'M' ? 'Less than ' : ''}${m[2]}${m[1] === 'P' ? '+' : ''} sm`;
    if (/^\d{4}$/.test(t)) return t === '9999' ? '10+ km' : `${Number(t).toLocaleString()} m`;
  }
  return '';
};

export const cloudLines = (clouds: MetarCloud[] | null | undefined): string[] =>
  (clouds || []).map((c) => (c.ft === null ? 'Clear' : `${COVER[c.cover] || c.cover} ${c.ft.toLocaleString()}'${/CB|TCU/.test(c.text) ? ` ${c.text.split(' ').pop()}` : ''}`));

/* ---------- Time zones ---------- */

// The main zone of each US state, from the airport's region ("US-OH").
// Good enough for times on the airport screen; split states use the zone
// most of their airports are in.
const US_ZONES: Record<string, string> = {
  AL: 'America/Chicago', AK: 'America/Anchorage', AZ: 'America/Phoenix', AR: 'America/Chicago', CA: 'America/Los_Angeles', CO: 'America/Denver',
  CT: 'America/New_York', DE: 'America/New_York', DC: 'America/New_York', FL: 'America/New_York', GA: 'America/New_York', HI: 'Pacific/Honolulu',
  ID: 'America/Boise', IL: 'America/Chicago', IN: 'America/Indiana/Indianapolis', IA: 'America/Chicago', KS: 'America/Chicago', KY: 'America/New_York',
  LA: 'America/Chicago', ME: 'America/New_York', MD: 'America/New_York', MA: 'America/New_York', MI: 'America/Detroit', MN: 'America/Chicago',
  MS: 'America/Chicago', MO: 'America/Chicago', MT: 'America/Denver', NE: 'America/Chicago', NV: 'America/Los_Angeles', NH: 'America/New_York',
  NJ: 'America/New_York', NM: 'America/Denver', NY: 'America/New_York', NC: 'America/New_York', ND: 'America/Chicago', OH: 'America/New_York',
  OK: 'America/Chicago', OR: 'America/Los_Angeles', PA: 'America/New_York', RI: 'America/New_York', SC: 'America/New_York', SD: 'America/Chicago',
  TN: 'America/Chicago', TX: 'America/Chicago', UT: 'America/Denver', VT: 'America/New_York', VA: 'America/New_York', WA: 'America/Los_Angeles',
  WV: 'America/New_York', WI: 'America/Chicago', WY: 'America/Denver', PR: 'America/Puerto_Rico', GU: 'Pacific/Guam', VI: 'America/St_Thomas',
};

// IANA zone for an airport, or undefined (the phone's own zone).
export function airportZone(region: string | null | undefined): string | undefined {
  const m = String(region || '').match(/^US-([A-Z]{2})$/);
  return m ? US_ZONES[m[1]] : undefined;
}

const dayKey = (ms: number, tz: string | undefined): string => new Date(ms).toLocaleDateString('en-CA', { timeZone: tz });

// "7:00 PM EST", with "Tomorrow" or the weekday when it is not today.
export function clockWords(ms: number | null | undefined, tz?: string, now: number = Date.now()): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return '';
  let time: string;
  try {
    time = new Date(ms).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  } catch {
    time = new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  }
  const today = dayKey(now, tz);
  const that = dayKey(ms, tz);
  if (that === today) return time;
  if (that === dayKey(now + 86400000, tz)) return `${time} Tomorrow`;
  if (that === dayKey(now - 86400000, tz)) return `${time} Yesterday`;
  return `${new Date(ms).toLocaleDateString('en-US', { timeZone: tz, weekday: 'short' })} ${time}`;
}

// "1h 58m ago"
export function agoWords(ms: number | null | undefined, now: number = Date.now()): string {
  if (!ms) return '';
  const min = Math.floor((now - ms) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const h = Math.floor(min / 60);
  if (h >= 48) return `${Math.floor(h / 24)}d ago`;
  return `${h}h ${min % 60}m ago`;
}

/* ---------- Distance and bearing ---------- */

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

// "11 nm SE" from one [lon, lat] to another.
export function offsetWords(from: readonly number[] | null | undefined, to: readonly number[] | null | undefined): string {
  if (!from || !to) return '';
  const R = Math.PI / 180;
  const [lon1, lat1] = from.map((v) => v * R);
  const [lon2, lat2] = to.map((v) => v * R);
  const d = 2 * Math.asin(Math.sqrt(Math.sin((lat2 - lat1) / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin((lon2 - lon1) / 2) ** 2)) * 3440.065;
  const y = Math.sin(lon2 - lon1) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(lon2 - lon1);
  const brg = (Math.atan2(y, x) / R + 360) % 360;
  return `${Math.round(d)} nm ${COMPASS[Math.round(brg / 45) % 8]}`;
}

/* ---------- TAF ---------- */

/** Conditions for one TAF period or change group; null where the group says nothing. */
export type TafConditions = {
  wind: MetarWind | null;
  /** In the screen's words, e.g. "6 sm". */
  visibility: string | null;
  visSm: number | undefined;
  clouds: MetarCloud[] | null;
  ceilingFt: number | null | undefined;
  weather: string[] | null;
  shear: string | null;
};

/** TEMPO / PROB group, shown under the period it falls in. */
export type TafTemporary = {
  /** "Temporarily" or "30% chance". */
  label: string;
  from: number | null;
  to: number | null;
  conditions: TafConditions;
  category: FlightCategory | null;
};

export type TafPeriod = {
  /** ms since epoch (UTC). */
  from: number | null;
  to: number | null;
  conditions: TafConditions;
  temporary: TafTemporary[];
  kind: 'BASE' | 'FM' | 'BECMG';
  category: FlightCategory | null;
};

export type TafLine = { text: string; category: FlightCategory | null };

export type Taf = {
  station: string;
  issuedAt: number | null;
  validFrom: number | null;
  validTo: number | null;
  /** The raw TAF, one change group a line. */
  lines: TafLine[];
  periods: TafPeriod[];
};

const CHANGE = /^(FM\d{6}|BECMG|TEMPO|PROB\d{2})$/;

// A TAF time (day of month, hour, minute) as ms, placed in the month of
// the issue time. Day numbers smaller than the issue day roll into the
// next month; hour 24 rolls into the next day.
function makeClock(issueMs: number) {
  const issue = new Date(issueMs);
  return (dd: number, hh: number, mm = 0): number => {
    const y = issue.getUTCFullYear();
    let mo = issue.getUTCMonth();
    if (dd < issue.getUTCDate() - 10) mo += 1;
    return Date.UTC(y, mo, dd, hh, mm);
  };
}

function issueTime(token: string | undefined, now: number): number | null {
  const m = token?.match(/^(\d{2})(\d{2})(\d{2})Z$/);
  if (!m) return null;
  const d = new Date(now);
  const y = d.getUTCFullYear();
  let mo = d.getUTCMonth();
  if (Number(m[1]) > d.getUTCDate() + 1) mo -= 1; // issued last month
  return Date.UTC(y, mo, Number(m[1]), Number(m[2]), Number(m[3]));
}

// Conditions for one group's tokens, in the screen's words.
function conditions(tokens: string[]): TafConditions {
  const shear = tokens.find((t) => /^WS\d{3}\/\d{5,6}KT$/.test(t));
  const plain = tokens.filter((t) => t !== shear);
  const decoded: Partial<DecodedMetar> = decodeMetar(`XXXX 000000Z ${plain.join(' ')}`) || {};
  if (plain.includes('NSW')) decoded.weather = ['NSW'];
  const ws = shear?.match(/^WS(\d{3})\/(\d{3})(\d{2,3})KT$/);
  return {
    wind: decoded.wind || null,
    visibility: visibilityWords(plain) || null,
    visSm: decoded.visibility?.sm,
    clouds: decoded.clouds?.length ? decoded.clouds : null,
    ceilingFt: decoded.clouds?.length ? decoded.ceilingFt : undefined,
    weather: decoded.weather?.length ? decoded.weather : null,
    shear: ws ? `${(Number(ws[1]) * 100).toLocaleString()}' AGL: ${ws[2]}° at ${Number(ws[3])} kts` : null,
  };
}

// Later conditions laid over earlier ones (BECMG and TEMPO only give what changes).
function overlay(base: TafConditions, top: TafConditions): TafConditions {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(top)) if (v !== null && v !== undefined) out[k] = v;
  if (top.clouds) out.ceilingFt = top.ceilingFt;
  return out as TafConditions;
}

function categoryOf(c: TafConditions | null | undefined): FlightCategory | null {
  if (!c) return null;
  return categoryFrom({ visibility: c.visSm === undefined ? undefined : { sm: c.visSm }, ceilingFt: c.ceilingFt ?? null });
}

type Group = {
  kind: string;
  label?: string;
  from: number | null;
  to: number | null;
  tokens: string[];
  text: string;
  category?: FlightCategory | null;
};

type PendingTemp = TafTemporary & { after: TafPeriod; group: Group };

export function parseTaf(raw: string | null | undefined, now: number = Date.now()): Taf | null {
  if (!raw) return null;
  const tokens = raw.replace(/=+$/, '').replace(/\s+/g, ' ').trim().split(' ');
  let i = 0;
  while (/^(TAF|AMD|COR)$/.test(tokens[i])) i++;
  const station = tokens[i++];
  const issuedAt = issueTime(tokens[i], now);
  if (issuedAt !== null) i++;
  const clock = makeClock(issuedAt ?? now);
  const range = (t: string | undefined): [number, number] | null => {
    const m = t?.match(/^(\d{2})(\d{2})\/(\d{2})(\d{2})$/);
    return m ? [clock(+m[1], +m[2]), clock(+m[3], +m[4])] : null;
  };
  const valid = range(tokens[i]);
  if (valid) i++;
  const head = tokens.slice(0, i).join(' ');

  // Split into groups.
  const groups: Group[] = [{ kind: 'BASE', from: valid?.[0] ?? null, to: valid?.[1] ?? null, tokens: [], text: head }];
  while (i < tokens.length) {
    const t = tokens[i];
    if (CHANGE.test(t)) {
      const g: Group = { kind: t.startsWith('FM') ? 'FM' : t.startsWith('PROB') ? 'PROB' : t, label: t, from: null, to: null, tokens: [], text: t };
      if (g.kind === 'FM') {
        g.from = clock(+t.slice(2, 4), +t.slice(4, 6), +t.slice(6, 8));
      } else {
        if (g.kind === 'PROB' && tokens[i + 1] === 'TEMPO') {
          i++;
          g.label = `${t} TEMPO`;
          g.text += ' TEMPO';
        }
        const r = range(tokens[i + 1]);
        if (r) {
          i++;
          [g.from, g.to] = r;
          g.text += ` ${tokens[i]}`;
        }
      }
      groups.push(g);
    } else {
      const g = groups[groups.length - 1];
      g.tokens.push(t);
      g.text += ` ${t}`;
    }
    i++;
  }

  // Main periods: the base and each FM; BECMG changes the period it falls in.
  const periods: TafPeriod[] = [];
  const temps: PendingTemp[] = [];
  let current: TafPeriod | null = null;
  for (const g of groups) {
    const c = conditions(g.tokens);
    if (g.kind === 'BASE' || g.kind === 'FM') {
      if (current) current.to = g.from;
      current = { from: g.from, to: valid?.[1] ?? null, conditions: c, temporary: [], kind: g.kind, category: null };
      periods.push(current);
      g.category = categoryOf(c);
    } else if (g.kind === 'BECMG' && current) {
      current.to = g.from;
      current = { from: g.from, to: valid?.[1] ?? null, conditions: overlay(current.conditions, c), temporary: [], kind: 'BECMG', category: null };
      periods.push(current);
      g.category = categoryOf(current.conditions);
    } else if (current) {
      const merged = overlay(current.conditions, c);
      const label = g.kind === 'TEMPO' ? 'Temporarily' : (g.label ?? '').replace(/^PROB(\d{2}).*/, '$1% chance');
      temps.push({ label, from: g.from, to: g.to, conditions: c, category: categoryOf(merged), after: current, group: g });
      g.category = categoryOf(merged);
    }
  }
  // TEMPO and PROB belong to the period their start time falls in, which is
  // not always the one written just before them.
  for (const t of temps) {
    const { after, group, ...temp } = t;
    const from = temp.from;
    const home = (from != null && periods.find((p) => (p.from ?? 0) <= from && (p.to == null || from < p.to))) || after;
    temp.category = categoryOf(overlay(home.conditions, temp.conditions));
    group.category = temp.category;
    home.temporary.push(temp);
  }
  for (const p of periods) p.category = categoryOf(p.conditions);

  return {
    station,
    issuedAt,
    validFrom: valid?.[0] ?? null,
    validTo: valid?.[1] ?? null,
    lines: groups.map((g) => ({ text: g.text.trim(), category: g.category || null })),
    periods,
  };
}
