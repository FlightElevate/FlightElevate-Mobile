import { api } from '@/modules/core/api';
import { readJson, writeJson } from '@/modules/core/storage';

/** Column totals from GET /logbooks/totals?scope=lifetime (the pilot's own logbook, every school). */
export type Totals = Record<string, number | string | null> & { entry_count?: number };

const CACHE_KEY = 'fe_totals_cache';

export async function fetchTotals(): Promise<{ totals: Totals | null; fromCache: boolean }> {
  try {
    const { data } = await api<{ totals: Totals }>('/logbooks/totals?scope=lifetime');
    await writeJson(CACHE_KEY, data.totals);
    return { totals: data.totals, fromCache: false };
  } catch {
    return { totals: await readJson<Totals | null>(CACHE_KEY, null), fromCache: true };
  }
}
