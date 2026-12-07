// FAA airport diagrams and procedure charts (d-TPP) for the airport screen, same as the
// website: the index is aviation/tpp.json (built by `npm run map:charts`), the PDFs are the
// FAA's own (aeronav.faa.gov). The index is saved on the phone and refreshed when a new
// cycle is due; each chart PDF is saved the first time it is opened, so charts you have
// looked at (and Chart Supplement pages) open without signal.
import { Directory, File, Paths } from 'expo-file-system';

import { WEB_URL } from '@/config';

const INDEX_URL = `${WEB_URL}/aviation/tpp.json`;
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** [code, name, pdf file] */
type IndexChart = [string, string, string];
type IndexAirport = { faa: string; name: string; military?: boolean; lon?: number; lat?: number; charts: IndexChart[] };
type ChartsIndex = {
  cycle: string;
  from: string;
  to: string;
  base: string;
  local: { path: string; charts: string } | null;
  airports: Record<string, IndexAirport>;
};

export type Chart = { code: string; name: string; url: string };
export type AirportCharts = {
  key: string;
  name: string;
  cycle: string;
  validTo: string;
  expired: boolean;
  diagrams: Chart[];
  groups: { code: string; label: string; charts: Chart[] }[];
};

// Order and names of the groups on the Procedures tab.
const GROUPS: [string, string][] = [
  ['IAP', 'Approaches'],
  ['DP', 'Departures'],
  ['ODP', 'Obstacle departures'],
  ['STR', 'Arrivals'],
  ['MIN', 'Minimums'],
  ['HOT', 'Hot spots'],
  ['LAH', 'LAHSO'],
];

const aviationDir = () => new Directory(Paths.document, 'aviation');
const indexFile = () => new File(aviationDir(), 'tpp.json');
const chartsDir = () => new Directory(Paths.document, 'charts');

// "12/24/26" (the d-TPP end date, 0901Z): true once that day has passed.
function isPast(mmddyy: string) {
  const m = String(mmddyy).match(/^(\d{2})\/(\d{2})\/(\d{2})$/);
  if (!m) return false;
  return Date.UTC(2000 + Number(m[3]), Number(m[1]) - 1, Number(m[2]), 9, 1) < Date.now();
}
const validToOf = (idx: ChartsIndex) => idx.to.split(/\s+/).pop() ?? '';

let indexPromise: Promise<ChartsIndex | null> | null = null;
let faaToKey: Map<string, string> | null = null;

async function fetchIndex(): Promise<ChartsIndex | null> {
  const res = await fetch(INDEX_URL, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`tpp.json HTTP ${res.status}`);
  const text = await res.text();
  const idx = JSON.parse(text) as ChartsIndex;
  if (!idx?.airports) return null;
  try {
    aviationDir().create({ intermediates: true, idempotent: true });
    indexFile().write(text);
  } catch {
    // Not saved; fetched again next time.
  }
  return idx;
}

async function readSaved(): Promise<ChartsIndex | null> {
  try {
    const f = indexFile();
    return f.exists ? (JSON.parse(await f.text()) as ChartsIndex) : null;
  } catch {
    return null;
  }
}

/** The charts index: the saved copy (refreshed when old or past its cycle), else the website's. */
export function loadChartsIndex(): Promise<ChartsIndex | null> {
  if (!indexPromise) {
    indexPromise = (async () => {
      const saved = await readSaved();
      const f = indexFile();
      const age = f.exists && f.modificationTime ? Date.now() - f.modificationTime : Infinity;
      const stale = !saved || age > MAX_AGE_MS || isPast(validToOf(saved));
      let idx = saved;
      if (stale) idx = (await fetchIndex().catch(() => null)) ?? saved;
      if (idx) faaToKey = new Map(Object.entries(idx.airports).map(([k, a]) => [a.faa, k]));
      else indexPromise = null; // try again next time
      return idx;
    })();
  }
  return indexPromise;
}

function findAirport(idx: ChartsIndex, ident: string) {
  const id = ident.toUpperCase();
  const key = idx.airports[id]
    ? id
    : faaToKey?.get(id) || (id.length === 4 && id[0] === 'K' ? faaToKey?.get(id.slice(1)) : undefined);
  return key ? { key, ...idx.airports[key] } : null;
}

function chartUrl(idx: ChartsIndex, code: string, pdf: string) {
  const local = idx.local && (idx.local.charts === 'all' || code === 'APD');
  return local ? `${WEB_URL}/aviation/${idx.local!.path}${pdf}` : `${idx.base}${pdf}`;
}

/** FAA charts for one airport, or null when the FAA publishes none (outside the US, or no procedures). */
export async function loadAirportCharts(ident: string): Promise<AirportCharts | null> {
  const idx = await loadChartsIndex();
  if (!idx || !ident) return null;
  const apt = findAirport(idx, ident);
  if (!apt) return null;
  const toChart = ([code, name, pdf]: IndexChart): Chart => ({ code, name, url: chartUrl(idx, code, pdf) });
  const validTo = validToOf(idx);
  return {
    key: apt.key,
    name: apt.name,
    cycle: idx.cycle,
    validTo,
    expired: isPast(validTo),
    diagrams: apt.charts.filter((c) => c[0] === 'APD').map(toChart),
    groups: GROUPS.map(([code, label]) => ({
      code,
      label,
      charts: apt.charts.filter((c) => c[0] === code).map(toChart),
    })).filter((g) => g.charts.length),
  };
}

/** Every chart PDF (diagrams, approaches, departures, arrivals...) for airports inside [west, south, east, north]. */
export function chartUrlsInBbox(idx: ChartsIndex, bbox: [number, number, number, number]): string[] {
  const [w, s, e, n] = bbox;
  const urls: string[] = [];
  for (const apt of Object.values(idx.airports)) {
    if (apt.lon == null || apt.lat == null || apt.lon < w || apt.lon > e || apt.lat < s || apt.lat > n) continue;
    for (const [code, , pdf] of apt.charts) urls.push(chartUrl(idx, code, pdf));
  }
  return urls;
}

export type { ChartsIndex };

/** Where savedChart keeps a URL's file. */
export function chartFileFor(url: string): File {
  const parts = url.replace(/^https?:\/\/[^/]+\//, '').split(/[?#]/)[0].split('/').filter(Boolean);
  const name = (parts.pop() || 'chart.pdf').replace(/[^\w.-]/g, '_');
  const folderName = parts.join('_').replace(/[^\w.-]/g, '_') || 'misc';
  return new File(new Directory(chartsDir(), folderName), name);
}

/** Saved d-TPP folders from older cycles (charts/d-tpp_2611 ...): removed once a newer cycle is saved. */
export function removeOldCycles(cycle: string) {
  try {
    const dir = chartsDir();
    if (!dir.exists) return;
    for (const item of dir.list()) {
      if (item instanceof Directory && /^d-tpp_\d+$/.test(item.name) && item.name !== `d-tpp_${cycle}`) item.delete();
    }
  } catch {
    // Not critical: tried again after the next download.
  }
}

/**
 * The saved copy of a chart or Chart Supplement PDF, downloading it the first time.
 * Files are kept per cycle/edition folder (from the URL), so a new cycle never shows an old chart.
 * Returns the local file:// URI, or throws when it is not saved and can't be downloaded.
 */
export async function savedChart(url: string): Promise<string> {
  // https://aeronav.faa.gov/d-tpp/2612/00203IL5L.PDF -> charts/d-tpp_2612/00203IL5L.PDF
  const file = chartFileFor(url);
  const folder = file.parentDirectory;
  const name = file.name;
  if (file.exists && (file.size ?? 0) > 0) return file.uri;
  folder.create({ intermediates: true, idempotent: true });
  const temp = new File(folder, `${name}.download`);
  if (temp.exists) temp.delete();
  await File.downloadFileAsync(url, temp, { idempotent: true });
  if (file.exists) file.delete();
  temp.move(file);
  return file.uri;
}
