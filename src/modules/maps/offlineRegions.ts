import { Directory, File, Paths } from 'expo-file-system';
import { useSyncExternalStore } from 'react';

import { MAP_TILES_URL } from '@/config';

/**
 * Offline map downloads: one region per FAA sectional chart (plus whole countries outside the US).
 * Each region is a small .pmtiles cut from the big R2 files (scripts/make-map-regions.sh builds
 * them and regions.json). The app downloads a region's files and reads them from the phone, so the
 * basemap and sectional work without signal.
 *
 * State lives in one shared store (not per screen), so the Downloads tab and the map see the same
 * downloads, and the map only re-renders when the set of downloaded regions changes, not on every
 * progress update.
 */
export type RegionFileKind = 'basemap' | 'sectional' | AddOnKind;
/** Optional extras a region offers next to its download: the FAA IFR enroute charts. */
export type AddOnKind = 'ifr-low' | 'ifr-high';
export const ADD_ON_LABELS: Record<AddOnKind, string> = { 'ifr-low': 'IFR Low', 'ifr-high': 'IFR High' };

/**
 * Basemap detail level. "standard" is cut from the world file (zoom 12 today); "detailed" files
 * (zoom 13+) are built per region, so they can be added region by region without a full
 * high-detail world file. The sectional is the same for every level.
 */
export type DetailLevel = 'standard' | 'detailed';

export type RegionFile = {
  kind: RegionFileKind;
  url: string;
  bytes: number;
  /** Basemap only; files without a level are "standard". */
  level?: DetailLevel;
  maxzoom?: number;
  /** An add-on (IFR charts): not part of the region download or its size. */
  optional?: boolean;
};

export type Region = {
  id: string;
  name: string;
  /** Heading the region is listed under, e.g. "Sectional charts · Alaska". */
  group?: string;
  /** [west, south, east, north] */
  bbox: [number, number, number, number];
  maxzoom: number;
  files: RegionFile[];
};

type Catalog = { version: string; regions: Region[] };

/** A region saved on the phone: local file paths per kind and the catalog version. */
export type InstalledRegion = {
  id: string;
  name: string;
  group?: string;
  bbox: Region['bbox'];
  maxzoom: number;
  level: DetailLevel;
  version: string;
  files: Partial<Record<RegionFileKind, string>>;
  bytes: number;
};

export type DownloadState = { id: string; level: DetailLevel; bytesWritten: number; totalBytes: number };

const levelOf = (file: RegionFile): DetailLevel => file.level ?? 'standard';

/** Detail levels a region offers, with download size and max zoom for each. */
export function regionLevels(region: Region): { level: DetailLevel; bytes: number; maxzoom: number }[] {
  const extra = region.files.filter((f) => f.kind !== 'basemap' && !f.optional).reduce((sum, f) => sum + f.bytes, 0);
  return region.files
    .filter((f) => f.kind === 'basemap')
    .map((f) => ({ level: levelOf(f), bytes: f.bytes + extra, maxzoom: f.maxzoom ?? region.maxzoom }))
    .sort((a, b) => a.bytes - b.bytes);
}

/** The add-ons (IFR charts) a region offers. */
export function regionAddOns(region: Region): RegionFile[] {
  return region.files.filter((f) => f.optional && (f.kind === 'ifr-low' || f.kind === 'ifr-high'));
}

/** Files to download for a region at a detail level: that level's basemap plus the rest. */
function filesFor(region: Region, level: DetailLevel): RegionFile[] {
  return region.files.filter((f) => !f.optional && (f.kind !== 'basemap' || levelOf(f) === level));
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes >= 1e6) return `${Math.round(bytes / 1e6)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

// regions.json sits next to the big files: https://tiles.flightelevate.com/tiles/regions/regions.json
const REGIONS_URL = `${MAP_TILES_URL.replace(/\/[^/]*$/, '')}/regions/regions.json`;

const root = () => new Directory(Paths.document, 'regions');
const installedFile = () => new File(root(), 'installed.json');
const catalogFile = () => new File(root(), 'catalog.json');

async function readJSON<T>(file: File, fallback: T): Promise<T> {
  try {
    return file.exists ? (JSON.parse(await file.text()) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(file: File, value: unknown) {
  try {
    file.write(JSON.stringify(value));
  } catch {
    // Not critical; rebuilt on the next change.
  }
}

// ---------------------------------------------------------------- shared store

type State = {
  catalog: Region[];
  catalogVersion: string | null;
  installed: Record<string, InstalledRegion>;
  download: DownloadState | null;
  error: string | null;
  /** True while the list of regions is being fetched. */
  loading: boolean;
};

let state: State = { catalog: [], catalogVersion: null, installed: {}, download: null, error: null, loading: true };
const listeners = new Set<() => void>();
let abort: AbortController | null = null;
let started = false;

function setState(change: Partial<State>) {
  state = { ...state, ...change };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!started) {
    started = true;
    void init();
  }
  return () => listeners.delete(listener);
}

/**
 * iOS moves the app's Documents folder (a new container id) on reinstall and on some updates,
 * so saved absolute paths go stale. Rebuild each file's path from the current folder, and drop
 * a region whose files are really gone.
 */
function relocate(saved: Record<string, InstalledRegion>): Record<string, InstalledRegion> {
  const out: Record<string, InstalledRegion> = {};
  for (const region of Object.values(saved)) {
    const files: InstalledRegion['files'] = {};
    let complete = true;
    for (const [kind, uri] of Object.entries(region.files) as [RegionFileKind, string | undefined][]) {
      if (!uri) continue;
      const file = new File(root(), region.id, uri.split('/').pop() ?? '');
      if (file.exists) files[kind] = file.uri;
      else complete = false;
    }
    if (complete && Object.keys(files).length) out[region.id] = { ...region, files };
  }
  if (Object.keys(out).length !== Object.keys(saved).length || JSON.stringify(out) !== JSON.stringify(saved)) {
    writeJSON(installedFile(), out);
  }
  return out;
}

async function init() {
  try {
    root().create({ intermediates: true, idempotent: true });
  } catch {
    // Already exists.
  }
  const saved = relocate(await readJSON<Record<string, InstalledRegion>>(installedFile(), {}));
  const cached = await readJSON<Catalog | null>(catalogFile(), null);
  setState({
    installed: saved,
    ...(cached ? { catalog: cached.regions, catalogVersion: cached.version } : {}),
  });
  await refreshCatalog();
}

/** Fetch the list of regions; keeps the saved list when offline. */
export async function refreshCatalog() {
  setState({ loading: true });
  try {
    const response = await fetch(REGIONS_URL, { cache: 'no-cache' });
    if (!response.ok) throw new Error(`regions.json HTTP ${response.status}`);
    const fresh = (await response.json()) as Catalog;
    if (Array.isArray(fresh?.regions)) {
      writeJSON(catalogFile(), fresh);
      setState({ catalog: fresh.regions, catalogVersion: fresh.version });
    }
  } catch {
    // Offline or not published yet.
  } finally {
    setState({ loading: false });
  }
}

function saveInstalled(next: Record<string, InstalledRegion>) {
  writeJSON(installedFile(), next);
  setState({ installed: next });
}

export function removeRegion(id: string) {
  try {
    const folder = new Directory(root(), id);
    if (folder.exists) folder.delete();
  } catch {
    // Already gone.
  }
  const next = { ...state.installed };
  delete next[id];
  saveInstalled(next);
}

export function cancelDownload() {
  abort?.abort();
}

export async function downloadRegion(region: Region, level: DetailLevel = 'standard') {
  if (state.download) return;
  const controller = new AbortController();
  abort = controller;
  const toDownload = filesFor(region, level);
  const totalBytes = toDownload.reduce((sum, f) => sum + f.bytes, 0);
  const maxzoom = toDownload.find((f) => f.kind === 'basemap')?.maxzoom ?? region.maxzoom;
  setState({ error: null, download: { id: region.id, level, bytesWritten: 0, totalBytes } });

  const folder = new Directory(root(), region.id);
  const wasInstalled = !!state.installed[region.id];
  let lastUpdate = 0;
  try {
    folder.create({ intermediates: true, idempotent: true });
    const files: InstalledRegion['files'] = {};
    let done = 0;
    for (const file of toDownload) {
      // The level is in the name, so an upgrade never overwrites a file the map has open.
      const name = file.kind === 'basemap' ? `basemap-${level}` : file.kind;
      const target = new File(folder, `${name}.pmtiles`);
      const temp = new File(folder, `${name}.download`);
      if (temp.exists) temp.delete();
      await File.downloadFileAsync(file.url, temp, {
        idempotent: true,
        signal: controller.signal,
        onProgress: ({ bytesWritten }) => {
          // A few updates a second is plenty for a progress bar.
          const now = Date.now();
          if (now - lastUpdate < 250) return;
          lastUpdate = now;
          setState({ download: { id: region.id, level, bytesWritten: done + bytesWritten, totalBytes } });
        },
      });
      if (target.exists) target.delete();
      temp.move(target);
      files[file.kind] = target.uri;
      done += file.bytes;
    }
    // Add-ons saved earlier stay with the region (an update replaces only its own files).
    const before = state.installed[region.id];
    let addOnBytes = 0;
    for (const kind of Object.keys(ADD_ON_LABELS) as AddOnKind[]) {
      const uri = before?.files[kind];
      if (uri && new File(uri).exists) {
        files[kind] = uri;
        addOnBytes += new File(uri).size ?? 0;
      }
    }
    // Remove the other level's basemap after switching levels.
    const other = new File(folder, `basemap-${level === 'standard' ? 'detailed' : 'standard'}.pmtiles`);
    if (other.exists) other.delete();

    saveInstalled({
      ...state.installed,
      [region.id]: {
        id: region.id,
        name: region.name,
        group: region.group,
        bbox: region.bbox,
        maxzoom,
        level,
        version: state.catalogVersion ?? '',
        files,
        bytes: totalBytes + addOnBytes,
      },
    });
  } catch {
    if (!controller.signal.aborted) {
      setState({ error: `Could not download ${region.name}. Check your connection and try again.` });
    }
    try {
      if (folder.exists && !wasInstalled) folder.delete();
    } catch {
      // Leave partial files; they are replaced on the next try.
    }
  } finally {
    abort = null;
    setState({ download: null });
  }
}

/** Download one add-on (IFR Low or IFR High) for a region already on the device. */
export async function downloadAddOn(region: Region, kind: AddOnKind) {
  const saved = state.installed[region.id];
  const file = regionAddOns(region).find((f) => f.kind === kind);
  if (state.download || !saved || !file) return;
  const controller = new AbortController();
  abort = controller;
  const level = saved.level;
  setState({ error: null, download: { id: region.id, level, bytesWritten: 0, totalBytes: file.bytes } });
  const folder = new Directory(root(), region.id);
  let lastUpdate = 0;
  try {
    folder.create({ intermediates: true, idempotent: true });
    const target = new File(folder, `${kind}.pmtiles`);
    const temp = new File(folder, `${kind}.download`);
    if (temp.exists) temp.delete();
    await File.downloadFileAsync(file.url, temp, {
      idempotent: true,
      signal: controller.signal,
      onProgress: ({ bytesWritten }) => {
        const now = Date.now();
        if (now - lastUpdate < 250) return;
        lastUpdate = now;
        setState({ download: { id: region.id, level, bytesWritten, totalBytes: file.bytes } });
      },
    });
    if (target.exists) target.delete();
    temp.move(target);
    const current = state.installed[region.id] ?? saved;
    // A fresh handle: the size read from `target` can be 0 right after the move.
    const size = new File(folder, `${kind}.pmtiles`).size || file.bytes;
    saveInstalled({
      ...state.installed,
      [region.id]: { ...current, files: { ...current.files, [kind]: target.uri }, bytes: current.bytes + size },
    });
  } catch {
    if (!controller.signal.aborted) setState({ error: `Could not download ${ADD_ON_LABELS[kind]} for ${region.name}. Try again.` });
  } finally {
    abort = null;
    setState({ download: null });
  }
}

/** Delete one add-on from a region on the device. */
export function removeAddOn(id: string, kind: AddOnKind) {
  const saved = state.installed[id];
  const uri = saved?.files[kind];
  if (!saved || !uri) return;
  let bytes = 0;
  try {
    const f = new File(uri);
    bytes = f.size || 0;
    if (f.exists) f.delete();
  } catch {
    // Already gone.
  }
  const files = { ...saved.files };
  delete files[kind];
  saveInstalled({ ...state.installed, [id]: { ...saved, files, bytes: Math.max(0, saved.bytes - bytes) } });
}

// ---------------------------------------------------------------- hooks

const getState = () => state;
const getInstalled = () => state.installed;

/** Everything about downloads: for the Downloads tab. */
export function useOfflineRegions() {
  const s = useSyncExternalStore(subscribe, getState);
  const outdated = Object.values(s.installed)
    .filter((r) => s.catalogVersion && r.version !== s.catalogVersion)
    .map((r) => r.id);
  return { ...s, outdated };
}

/**
 * Only the downloaded regions: for the map. Changes only when a region is added, upgraded or
 * deleted, so download progress never re-renders the map.
 */
export function useInstalledRegions() {
  return useSyncExternalStore(subscribe, getInstalled);
}
