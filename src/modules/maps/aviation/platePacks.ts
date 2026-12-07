// Plates for a download region: every FAA chart (airport diagrams, approaches, departures,
// arrivals...) for the airports inside the region, saved on the device so they open without
// signal. The PDFs come straight from the FAA (the same files the airport screen opens), so
// nothing extra is hosted. Plates change every 28-day cycle: a region saved for an older cycle
// shows "update", and older cycles are deleted once a newer one is saved.
import { Directory, File, Paths } from 'expo-file-system';
import { useEffect, useSyncExternalStore } from 'react';

import { chartFileFor, chartUrlsInBbox, loadChartsIndex, removeOldCycles, savedChart } from './charts';

type Bbox = [number, number, number, number];

/** A region's plates saved on the device. */
export type PlatePack = { cycle: string; count: number; bytes: number; bbox: Bbox };
export type PlateJob = { id: string; done: number; total: number; failed: number };

/** Average FAA plate PDF (sampled): only for the size shown before downloading. */
export const AVG_PLATE_BYTES = 226_000;
/** Plates fetched at once. */
const PARALLEL = 4;

type State = {
  packs: Record<string, PlatePack>;
  job: PlateJob | null;
  /** The current cycle and, per region bbox key, how many plates it has. */
  cycle: string | null;
  error: string;
};

const packsFile = () => new File(new Directory(Paths.document, 'charts'), 'plate-packs.json');

let state: State = { packs: {}, job: null, cycle: null, error: '' };
const listeners = new Set<() => void>();
const set = (change: Partial<State>) => {
  state = { ...state, ...change };
  listeners.forEach((l) => l());
};
let loaded = false;
let cancelled = false;

async function load() {
  if (loaded) return;
  loaded = true;
  try {
    const f = packsFile();
    if (f.exists) set({ packs: JSON.parse(await f.text()) as Record<string, PlatePack> });
  } catch {
    // Start empty.
  }
  const idx = await loadChartsIndex().catch(() => null);
  if (idx) set({ cycle: idx.cycle });
}

function savePacks(packs: Record<string, PlatePack>) {
  try {
    const f = packsFile();
    f.parentDirectory.create({ intermediates: true, idempotent: true });
    f.write(JSON.stringify(packs));
  } catch {
    // Rebuilt on the next download.
  }
}

/** How many plates a region has in the current cycle, and roughly how big (null until the index loads). */
export async function plateCount(bbox: Bbox): Promise<{ count: number; bytes: number } | null> {
  const idx = await loadChartsIndex().catch(() => null);
  if (!idx) return null;
  const count = chartUrlsInBbox(idx, bbox).length;
  return { count, bytes: count * AVG_PLATE_BYTES };
}

/** Download (or update) every plate for a region. One region at a time. */
export async function downloadPlates(id: string, bbox: Bbox) {
  if (state.job) return;
  cancelled = false;
  set({ error: '', job: { id, done: 0, total: 0, failed: 0 } });
  try {
    const idx = await loadChartsIndex();
    if (!idx) throw new Error('The chart list could not be loaded. Check your connection.');
    const urls = chartUrlsInBbox(idx, bbox);
    let next = 0;
    let done = 0;
    let failed = 0;
    let bytes = 0;
    set({ job: { id, done, total: urls.length, failed } });
    const worker = async () => {
      while (!cancelled && next < urls.length) {
        const url = urls[next++];
        try {
          await savedChart(url);
          bytes += chartFileFor(url).size ?? 0;
        } catch {
          failed++;
        }
        done++;
        if (done % 5 === 0 || done === urls.length) set({ job: { id, done, total: urls.length, failed } });
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    if (cancelled) return;
    const packs = { ...state.packs, [id]: { cycle: idx.cycle, count: urls.length - failed, bytes, bbox } };
    savePacks(packs);
    set({ packs, cycle: idx.cycle, error: failed ? `${failed} plates could not be downloaded. Try Update plates again.` : '' });
    removeOldCycles(idx.cycle);
  } catch (e) {
    set({ error: e instanceof Error ? e.message : 'Plates could not be downloaded.' });
  } finally {
    set({ job: null });
  }
}

export function cancelPlates() {
  cancelled = true;
}

/** Delete a region's plates, keeping any that another saved region also covers. */
export async function removePlates(id: string) {
  const pack = state.packs[id];
  if (!pack) return;
  const { [id]: _gone, ...rest } = state.packs;
  const idx = await loadChartsIndex().catch(() => null);
  if (idx) {
    const keep = new Set(Object.values(rest).flatMap((p) => chartUrlsInBbox(idx, p.bbox)));
    for (const url of chartUrlsInBbox(idx, pack.bbox)) {
      if (keep.has(url)) continue;
      try {
        const f = chartFileFor(url);
        if (f.exists) f.delete();
      } catch {
        // Skip a file that can't be removed.
      }
    }
  }
  savePacks(rest);
  set({ packs: rest });
}

/** Saved plate packs, the running download and the current cycle, shared by every screen. */
export function usePlatePacks() {
  useEffect(() => {
    void load();
  }, []);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}
