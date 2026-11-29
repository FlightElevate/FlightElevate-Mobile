import { api } from '@/modules/core/api';
import { readJson, writeJson } from '@/modules/core/storage';

import type { LogbookEntry, NewEntry } from './types';

/**
 * Offline backup of the pilot's whole logbook on the phone. The backend is the source of truth;
 * this copy is replaced in full every time the app syncs online, and wiped on sign-out.
 */
const CACHE_KEY = 'fe_logbook_cache';
const SYNCED_AT_KEY = 'fe_logbook_synced_at';
const PAGE_SIZE = 200;
const MAX_PAGES = 100; // safety stop: 20,000 entries

/** Every entry in the pilot's own logbook (all schools), newest first. */
async function fetchAllEntries(): Promise<LogbookEntry[]> {
  const all: LogbookEntry[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { data, meta } = await api<LogbookEntry[]>(`/logbooks?scope=mine&per_page=${PAGE_SIZE}&page=${page}`);
    all.push(...data);
    const lastPage = typeof meta?.last_page === 'number' ? meta.last_page : page;
    if (page >= lastPage || data.length === 0) break;
  }
  return all;
}

/**
 * Online: downloads the whole logbook and refreshes the backup on the phone.
 * Offline (or if the download fails part-way): the last full backup, so nothing is lost.
 */
export async function listEntries(): Promise<{ items: LogbookEntry[]; fromCache: boolean; syncedAt: string | null }> {
  try {
    const items = await fetchAllEntries();
    const syncedAt = new Date().toISOString();
    await writeJson(CACHE_KEY, items);
    await writeJson(SYNCED_AT_KEY, syncedAt);
    return { items, fromCache: false, syncedAt };
  } catch {
    return {
      items: await readJson<LogbookEntry[]>(CACHE_KEY, []),
      fromCache: true,
      syncedAt: await readJson<string | null>(SYNCED_AT_KEY, null),
    };
  }
}

export async function createEntry(entry: NewEntry): Promise<{ id: number }> {
  const { data } = await api<{ id: number }>('/logbooks', { method: 'POST', body: { ...entry, for_self: true } });
  return data;
}

export async function updateEntry(id: number, changes: Partial<NewEntry>): Promise<void> {
  await api(`/logbooks/${id}`, { method: 'PUT', body: changes });
}

/** The phone's backup of the logbook (no network). */
export function cachedEntries(): Promise<LogbookEntry[]> {
  return readJson<LogbookEntry[]>(CACHE_KEY, []);
}

/** Apply an offline edit to the phone's backup so the list shows it straight away. */
export async function patchCachedEntry(id: number, changes: Partial<NewEntry>): Promise<void> {
  const items = await cachedEntries();
  await writeJson(
    CACHE_KEY,
    items.map((e) => (e.id === id ? ({ ...e, ...changes, pending: true } as LogbookEntry) : e)),
  );
}

export const hours = (v: number | string | null | undefined): number => {
  const n = typeof v === 'string' ? parseFloat(v) : (v ?? 0);
  return Number.isFinite(n) ? n : 0;
};
