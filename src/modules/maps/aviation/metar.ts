// Small METAR reader for the airport screen's Weather tab: wind,
// visibility, weather, clouds, temperature and altimeter from the raw text,
// plus wind components for each runway. Only what the screen shows; the raw
// METAR is always shown next to it.

export type FlightCategory = 'VFR' | 'MVFR' | 'IFR' | 'LIFR';

export type MetarWind = {
  /** Degrees true; null when variable. */
  dir: number | null;
  speed: number;
  gust: number | null;
  variable: boolean;
  /** [from, to] when the direction varies, else empty. */
  range: number[];
};

export type MetarVisibility = {
  text: string;
  /** Statute miles. */
  sm: number;
};

export type MetarCloud = {
  /** FEW, SCT, BKN, OVC, VV, or CLR / SKC / NSC / NCD. */
  cover: string;
  text: string;
  /** Base in feet; null for clear. */
  ft: number | null;
};

export type DecodedMetar = {
  wind: MetarWind | null;
  visibility: MetarVisibility | null;
  /** Raw weather codes such as "-RA", "BR". */
  weather: string[];
  clouds: MetarCloud[];
  ceilingFt: number | null;
  tempC: number | null;
  dewC: number | null;
  /** "29.92 inHg" or "1013 hPa". */
  altimeter: string | null;
};

const WX_CODE = /^(-|\+|VC)?(MI|PR|BC|DR|BL|SH|TS|FZ)?(DZ|RA|SN|SG|IC|PL|GR|GS|UP|BR|FG|FU|VA|DU|SA|HZ|PY|PO|SQ|FC|SS|DS)*$/;
const COVER: Record<string, string> = { FEW: 'Few', SCT: 'Scattered', BKN: 'Broken', OVC: 'Overcast', VV: 'Vertical visibility' };

const temp = (s: string | undefined): number | null => (s ? (s.startsWith('M') ? -Number(s.slice(1)) : Number(s)) : null);

function parseVisibility(tokens: string[]): MetarVisibility | null {
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === 'CAVOK') return { text: '10 km or more (CAVOK)', sm: 10 };
    const sm = t.match(/^(P|M)?(\d+)?(?:\/(\d+))?SM$/);
    if (sm) {
      let value = sm[3] ? Number(sm[2]) / Number(sm[3]) : Number(sm[2]);
      // "1 1/2SM" is two tokens.
      const whole = /^\d+$/.test(tokens[i - 1] || '') && sm[3] ? Number(tokens[i - 1]) : 0;
      value += whole;
      const shown = whole ? `${whole} ${sm[2]}/${sm[3]}` : sm[3] ? `${sm[2]}/${sm[3]}` : sm[2];
      return { text: `${sm[1] === 'P' ? 'More than ' : sm[1] === 'M' ? 'Less than ' : ''}${shown} SM`, sm: value };
    }
    // International: four digits in metres (9999 = 10 km or more).
    if (/^\d{4}$/.test(t) && i > 1 && /KT$|MPS$|^\d{3}V\d{3}$/.test(tokens[i - 1])) {
      const m = Number(t);
      return { text: m === 9999 ? '10 km or more' : `${m.toLocaleString()} m`, sm: m / 1609.34 };
    }
  }
  return null;
}

export function decodeMetar(raw: string | null | undefined): DecodedMetar | null {
  if (!raw) return null;
  // Remarks are not decoded.
  const body = raw.split(/\sRMK\s/)[0];
  const tokens = body.trim().split(/\s+/);
  const out: DecodedMetar = { wind: null, visibility: parseVisibility(tokens), weather: [], clouds: [], ceilingFt: null, tempC: null, dewC: null, altimeter: null };

  const w = body.match(/\b(VRB|\d{3})(\d{2,3})(?:G(\d{2,3}))?(KT|MPS)\b/);
  if (w) {
    const toKt = w[4] === 'MPS' ? 1.944 : 1;
    out.wind = {
      dir: w[1] === 'VRB' ? null : Number(w[1]),
      speed: Math.round(Number(w[2]) * toKt),
      gust: w[3] ? Math.round(Number(w[3]) * toKt) : null,
      variable: w[1] === 'VRB',
      range: (body.match(/\b(\d{3})V(\d{3})\b/) || []).slice(1).map(Number),
    };
  }

  for (const t of tokens.slice(2)) {
    if (/^(FEW|SCT|BKN|OVC|VV)\d{3}/.test(t)) {
      const m = t.match(/^(FEW|SCT|BKN|OVC|VV)(\d{3})(CB|TCU)?/) as RegExpMatchArray;
      const ft = Number(m[2]) * 100;
      out.clouds.push({ cover: m[1], text: `${COVER[m[1]]} ${ft.toLocaleString()} ft${m[3] ? ` ${m[3]}` : ''}`, ft });
      if ((m[1] === 'BKN' || m[1] === 'OVC' || m[1] === 'VV') && out.ceilingFt === null) out.ceilingFt = ft;
    } else if (/^(CLR|SKC|NSC|NCD)$/.test(t)) {
      out.clouds.push({ cover: t, text: 'Clear', ft: null });
    } else if (t.length >= 2 && t !== 'AUTO' && t !== 'COR' && WX_CODE.test(t) && /[A-Z]{2}/.test(t)) {
      out.weather.push(t);
    }
  }

  const tdp = body.match(/\s(M?\d{2})\/(M?\d{2})?(?=\s|$)/);
  if (tdp) {
    out.tempC = temp(tdp[1]);
    out.dewC = temp(tdp[2]);
  }
  const a = body.match(/\bA(\d{4})\b/);
  const q = body.match(/\bQ(\d{4})\b/);
  if (a) out.altimeter = `${(Number(a[1]) / 100).toFixed(2)} inHg`;
  else if (q) out.altimeter = `${Number(q[1])} hPa`;
  return out;
}

// Same thresholds as the backend's FlightCategory, for stations where the
// category is missing.
export function categoryFrom(decoded: { visibility?: { sm: number } | null; ceilingFt?: number | null } | null | undefined): FlightCategory | null {
  if (!decoded) return null;
  const vis = decoded.visibility?.sm;
  const ceil = decoded.ceilingFt ?? null;
  if (vis === undefined && ceil === null) return null;
  const v = vis ?? 99;
  const c = ceil ?? 99999;
  if (v < 1 || c < 500) return 'LIFR';
  if (v < 3 || c < 1000) return 'IFR';
  if (v <= 5 || c <= 3000) return 'MVFR';
  return 'VFR';
}

export function windText(wind: MetarWind | null | undefined): string {
  if (!wind) return '';
  if (wind.speed === 0) return 'Calm';
  const dir = wind.variable ? 'Variable' : `${String(wind.dir).padStart(3, '0')}°`;
  const range = wind.range?.length === 2 ? ` (varying ${wind.range[0]}°–${wind.range[1]}°)` : '';
  return `${dir} at ${wind.speed} kt${wind.gust ? `, gusting ${wind.gust}` : ''}${range}`;
}

/** Just what runwayWinds needs from a runway (see Runway in airportInfo). */
export type RunwayHeadings = {
  le?: string | null;
  he?: string | null;
  leHdg?: number | null;
  heHdg?: number | null;
};

export type RunwayWind = {
  ident: string;
  /** Headwind in kt; negative is tailwind. */
  head: number;
  cross: number;
  from: 'left' | 'right';
};

// Head/crosswind for each runway end; best (most headwind) first.
// Runway headings from the airport data are true, like METAR wind.
export function runwayWinds(runways: RunwayHeadings[] | null | undefined, wind: Pick<MetarWind, 'dir' | 'speed' | 'gust' | 'variable'> | null | undefined): RunwayWind[] {
  if (!wind || wind.variable || wind.dir === null || !runways?.length) return [];
  const ends: RunwayWind[] = [];
  for (const r of runways) {
    const pairs: [string | null | undefined, number | null | undefined][] = [
      [r.le, r.leHdg],
      [r.he, r.heHdg],
    ];
    for (const [ident, hdg] of pairs) {
      if (!ident || hdg === null || hdg === undefined) continue;
      const rad = ((wind.dir - hdg) * Math.PI) / 180;
      const speed = wind.gust || wind.speed;
      ends.push({
        ident,
        head: Math.round(Math.cos(rad) * wind.speed),
        cross: Math.round(Math.abs(Math.sin(rad) * speed)),
        from: Math.sin(rad) >= 0 ? 'right' : 'left',
      });
    }
  }
  return ends.sort((x, y) => y.head - x.head);
}

// TAF with each change group on its own line.
export function formatTaf(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/\s+/g, ' ')
    .replace(/\s(FM\d{6}|BECMG|TEMPO|PROB\d{2}(?:\sTEMPO)?)\b/g, '\n  $1')
    .trim();
}
