// Runways and frequencies for the airport screen, from the files built by
// `npm run map:airports` (scripts/map/build-airport-info.mjs). Community
// data from OurAirports: good for planning, not official. US airports have no
// frequencies in these files: theirs is the FAA's list, through officialFrequencies below.
//
// The website serves one file per first letter: aviation/airports/<letter>.json
// (K.json is about 1.3 MB), an object keyed by identifier. Each file is saved on
// the phone, so airport info works without signal after the first use: a saved
// copy younger than 7 days is used as it is, an older one is used at once and
// refreshed in the background, and with no signal the saved one is used.
import { Directory, File, Paths } from 'expo-file-system';

import { WEB_URL } from '@/config';

import { loadSupplement, type Supplement } from './supplement';

const SOURCE_URL = `${WEB_URL}/aviation/airports`;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** Frequency as the airport screen lists it. */
export type Frequency = {
  /** e.g. "TWR", "CTAF", "ATIS", "UNIC" */
  type: string;
  description: string | null;
  mhz: number | null;
};

export type Runway = {
  /** Low-numbered end ("05"). */
  le: string | null;
  /** High-numbered end ("23"). */
  he: string | null;
  /** "05/23" */
  name: string;
  /** Feet. */
  length: number | null;
  width: number | null;
  /** Readable surface: Asphalt, Concrete, Turf, ... ("" when unknown). */
  surface: string;
  lighted: boolean;
  /** [lon, lat] of each runway end. */
  leEnd: [number, number] | null;
  heEnd: [number, number] | null;
  /** True headings; taken from the runway number when the file has none. */
  leHdg: number | null;
  heHdg: number | null;
  /** Displaced threshold, feet. */
  leDisp: number | null;
  heDisp: number | null;
};

export type AirportInfo = {
  /** The key it was found under (KIND for a search for IND). */
  ident: string;
  name: string;
  /** large_airport, small_airport, heliport, seaplane_base, ... */
  type: string;
  city: string;
  /** e.g. "US-OH" */
  region: string;
  /** Feet. */
  elevation: number | null;
  lon: number | undefined;
  lat: number | undefined;
  runways: Runway[];
  frequencies: Frequency[];
};

type RawRunway = [
  string | null,
  string | null,
  number | null,
  number | null,
  string | null,
  number | boolean | null,
  [number, number] | null,
  [number, number] | null,
  number | null | undefined,
  number | null | undefined,
  number | null,
  number | null,
];

// Compact entry in the shard files.
type RawAirport = {
  n: string;
  t: string;
  c: string;
  s: string;
  e: number | null;
  p?: [number, number];
  r?: RawRunway[];
  f?: [string, string | null, number | null][];
};

type Shard = Record<string, RawAirport>;

/* ---------- Saved copies ---------- */

const folder = () => new Directory(Paths.document, 'aviation', 'airports');
const shardFile = (letter: string) => new File(folder(), `${letter}.json`);
const metaFile = () => new File(folder(), 'saved.json');

// When each shard was last downloaded, kept in our own small file.
let savedTimes: Record<string, number> | undefined;

function ensureFolder() {
  try {
    folder().create({ intermediates: true, idempotent: true });
  } catch {
    // Already there.
  }
}

async function readSavedTimes(): Promise<Record<string, number>> {
  if (savedTimes) return savedTimes;
  try {
    const meta = metaFile();
    savedTimes = meta.exists ? (JSON.parse(await meta.text()) as Record<string, number>) : {};
  } catch {
    savedTimes = {};
  }
  return savedTimes;
}

async function markSaved(letter: string) {
  const times = await readSavedTimes();
  times[letter] = Date.now();
  try {
    metaFile().write(JSON.stringify(times));
  } catch {
    // Not critical: refreshed again next time.
  }
}

async function readSaved(letter: string): Promise<Shard | null> {
  try {
    const file = shardFile(letter);
    if (!file.exists) return null;
    const body = JSON.parse(await file.text()) as unknown;
    return body && typeof body === 'object' ? (body as Shard) : null;
  } catch {
    return null; // damaged copy: download again
  }
}

// Download next to the saved copy, check it, then swap, so a failed download never loses it.
async function download(letter: string): Promise<Shard> {
  ensureFolder();
  const temp = new File(folder(), `${letter}.download`);
  if (temp.exists) temp.delete();
  await File.downloadFileAsync(`${SOURCE_URL}/${letter}.json`, temp, { idempotent: true });
  let body: unknown;
  try {
    body = JSON.parse(await temp.text());
  } catch {
    temp.delete();
    throw new Error(`airports/${letter}.json is not valid`);
  }
  if (!body || typeof body !== 'object') {
    temp.delete();
    throw new Error(`airports/${letter}.json is empty`);
  }
  const target = shardFile(letter);
  if (target.exists) target.delete();
  temp.move(target);
  await markSaved(letter);
  return body as Shard;
}

/* ---------- Loading ---------- */

const shards = new Map<string, Promise<Shard | null>>();

async function loadShard(letter: string): Promise<Shard | null> {
  const saved = await readSaved(letter);
  if (saved) {
    const times = await readSavedTimes();
    const age = Date.now() - (times[letter] ?? 0);
    if (age > MAX_AGE_MS) {
      // Use the saved copy now; refresh for next time (fails quietly without signal).
      download(letter).then(
        (fresh) => shards.set(letter, Promise.resolve(fresh)),
        () => {},
      );
    }
    return saved;
  }
  try {
    return await download(letter);
  } catch {
    return null; // no copy and no signal
  }
}

function getShard(letter: string): Promise<Shard | null> {
  let p = shards.get(letter);
  if (!p) {
    p = loadShard(letter).then((shard) => {
      if (!shard) shards.delete(letter); // try again next time
      return shard;
    });
    shards.set(letter, p);
  }
  return p;
}

async function loadEntry(key: string): Promise<RawAirport | null> {
  const letter = /^[A-Z0-9]/.test(key[0]) ? key[0] : '_';
  const shard = await getShard(letter);
  return shard?.[key] || null;
}

const SURFACE: [RegExp, string][] = [
  [/^(ASP|BIT|TAR)/, 'Asphalt'],
  [/^(CON|PEM)/, 'Concrete'],
  [/^PAVED/, 'Paved'],
  [/^(TURF|GRS|GRASS)/, 'Turf'],
  [/^(GRV|GVL|GRAVEL)/, 'Gravel'],
  [/^(DIRT|EARTH|SOIL|CLAY)/, 'Dirt'],
  [/^(WATER|WAT)/, 'Water'],
  [/^SAND/, 'Sand'],
  [/^SNOW/, 'Snow'],
];

export function surfaceName(code: string | null | undefined): string {
  const c = String(code || '').toUpperCase();
  if (!c || c === 'UNK') return '';
  const hit = SURFACE.find(([re]) => re.test(c));
  return hit ? hit[1] : (code as string);
}

function toRunway(r: RawRunway): Runway {
  const [le, he, length, width, surface, lighted, leEnd, heEnd, leHdg, heHdg, leDisp, heDisp] = r;
  // Without a true heading, the runway number is near enough for a sketch.
  const fromIdent = (id: string | null): number | null => {
    const m = (id || '').match(/^\d{1,2}/);
    return m ? (Number(m[0]) % 36 || 36) * 10 : null;
  };
  return {
    le,
    he,
    name: [le, he].filter(Boolean).join('/'),
    length,
    width,
    surface: surfaceName(surface),
    lighted: Boolean(lighted),
    leEnd,
    heEnd,
    leHdg: leHdg ?? fromIdent(le),
    heHdg: heHdg ?? fromIdent(he),
    leDisp,
    heDisp,
  };
}

// { ident, name, type, city, region, elevation, lon, lat, runways, frequencies } or null.
export async function loadAirportInfo(ident: string | null | undefined): Promise<AirportInfo | null> {
  const id = String(ident || '').toUpperCase();
  if (!id) return null;
  // FAA three-letter codes (IND) are stored under the ICAO code (KIND).
  const keys = [id];
  if (id.length === 3 && /^[A-Z]{3}$/.test(id)) keys.push(`K${id}`);
  for (const key of keys) {
    const a = await loadEntry(key);
    if (!a) continue;
    return {
      ident: key,
      name: a.n,
      type: a.t,
      city: a.c,
      region: a.s,
      elevation: a.e,
      lon: a.p?.[0],
      lat: a.p?.[1],
      runways: (a.r || []).map(toRunway),
      frequencies: (a.f || []).map(([type, description, mhz]) => ({ type, description, mhz })),
    };
  }
  return null;
}

/** The FAA's own frequency list (US airports), or null where the FAA has none and the airport file's list stays. */
export function officialFrequencies(supplement: Supplement | null | undefined): Frequency[] | null {
  const list = supplement?.available ? supplement.airport?.details?.comms?.frequencies : null;
  return Array.isArray(list) && list.length ? list.map(({ type, description, mhz }) => ({ type, description, mhz })) : null;
}

/** The airport with the FAA's frequencies in place of the file's (same as the website). */
export async function withOfficialFrequencies(ident: string, info: AirportInfo | null): Promise<AirportInfo | null> {
  if (!info) return info;
  const list = officialFrequencies(await loadSupplement(ident).catch(() => null));
  return list ? { ...info, frequencies: list } : info;
}
