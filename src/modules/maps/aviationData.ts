import { Directory, File, Paths } from 'expo-file-system';
import { useEffect, useState } from 'react';

import { WEB_URL } from '@/config';

/**
 * Aviation data for the map (the same public files the website uses), kept on the phone so the
 * layers work without signal. On each map open: show the saved copy at once, then refresh it in
 * the background when it is older than MAX_AGE_MS. With no saved copy and no signal, the layer
 * stays empty until the first successful download.
 */
export type AviationDataset = 'airports' | 'airspace' | 'sua' | 'navaids' | 'airways' | 'fixes';

const SOURCE_URL = `${WEB_URL}/aviation`;
// FAA aeronautical data changes every 28 days (AIRAC); a weekly check is plenty and spares mobile data.
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const REMOTE_FILES: Record<AviationDataset, string> = {
  airports: 'airport-points.json', // compact list, turned into GeoJSON below
  airspace: 'airspace.geojson',
  sua: 'sua.geojson',
  navaids: 'navaids.geojson',
  airways: 'airways.geojson',
  fixes: 'fixes.geojson',
};

/** Saved file per dataset; `version` changes after a refresh so the map reloads it. */
export type AviationUris = Partial<Record<AviationDataset, { uri: string; version: number }>>;

export type AviationStatus = {
  /** When the oldest saved file was downloaded; null if nothing is saved yet. */
  savedAt: number | null;
  /** True while a background refresh is running. */
  updating: boolean;
  /** True if the last refresh failed (usually no signal); saved copies are still used. */
  offline: boolean;
};

const folder = () => new Directory(Paths.document, 'aviation');
const localFile = (dataset: AviationDataset) => new File(folder(), `${dataset}.geojson`);

// When each dataset was last saved, kept in our own small file (file modification times are
// not reliable across platforms).
type SavedTimes = Partial<Record<AviationDataset, number>>;
const metaFile = () => new File(folder(), 'saved.json');

async function readSavedTimes(): Promise<SavedTimes> {
  try {
    const meta = metaFile();
    return meta.exists ? JSON.parse(await meta.text()) : {};
  } catch {
    return {};
  }
}

function writeSavedTimes(times: SavedTimes) {
  try {
    metaFile().write(JSON.stringify(times));
  } catch {
    // Not critical: the data is refreshed again next time.
  }
}

/** Saved time for a dataset, or null if its file is missing. */
function savedTime(times: SavedTimes, dataset: AviationDataset): number | null {
  const time = times[dataset];
  return typeof time === 'number' && localFile(dataset).exists ? time : null;
}

// airport-points.json rows: [ident, iata, name, kind (L/M/S/W), lon, lat, elevation]
type AirportRow = [string, string | null, string, string, number, number, number | null];

function airportsToGeoJSON(text: string): string {
  const rows: AirportRow[] = JSON.parse(text)?.airports ?? [];
  return JSON.stringify({
    type: 'FeatureCollection',
    features: rows.map(([ident, iata, name, kind, lon, lat, elevation]) => ({
      type: 'Feature',
      properties: { ident, code: iata || ident, name, kind, elevation },
      geometry: { type: 'Point', coordinates: [lon, lat] },
    })),
  });
}

async function download(dataset: AviationDataset): Promise<void> {
  const url = `${SOURCE_URL}/${REMOTE_FILES[dataset]}`;
  const target = localFile(dataset);
  // Download next to the saved copy, then swap, so a failed download never loses it.
  const temp = new File(folder(), `${dataset}.download`);
  if (temp.exists) temp.delete();
  await File.downloadFileAsync(url, temp, { idempotent: true });

  if (dataset === 'airports') {
    target.write(airportsToGeoJSON(await temp.text()));
    temp.delete();
  } else {
    if (target.exists) target.delete();
    temp.move(target);
  }
}

/** Local file URIs for each aviation layer, plus whether they are saved for offline use. */
export function useAviationData() {
  const [uris, setUris] = useState<AviationUris>({});
  const [status, setStatus] = useState<AviationStatus>({ savedAt: null, updating: false, offline: false });

  useEffect(() => {
    let cancelled = false;
    const datasets = Object.keys(REMOTE_FILES) as AviationDataset[];

    const publish = (saved: SavedTimes) => {
      if (cancelled) return;
      const next: AviationUris = {};
      const times: number[] = [];
      for (const dataset of datasets) {
        const time = savedTime(saved, dataset);
        if (time !== null) {
          next[dataset] = { uri: localFile(dataset).uri, version: time };
          times.push(time);
        }
      }
      setUris(next);
      setStatus((s) => ({
        ...s,
        savedAt: times.length === datasets.length ? Math.min(...times) : null,
      }));
    };

    (async () => {
      try {
        folder().create({ intermediates: true, idempotent: true });
      } catch {
        // Folder already exists.
      }
      const saved = await readSavedTimes();
      publish(saved);

      const stale = datasets.filter((d) => {
        const time = savedTime(saved, d);
        return time === null || Date.now() - time > MAX_AGE_MS;
      });
      if (stale.length === 0) return;

      setStatus((s) => ({ ...s, updating: true }));
      const results = await Promise.allSettled(stale.map(download));
      results.forEach((result, i) => {
        if (result.status === 'fulfilled') saved[stale[i]] = Date.now();
      });
      writeSavedTimes(saved);
      if (cancelled) return;
      setStatus((s) => ({
        ...s,
        updating: false,
        offline: results.some((r) => r.status === 'rejected'),
      }));
      publish(saved);
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  return { uris, status };
}
