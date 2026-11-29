import { api } from '@/modules/core/api';
import { readJson, writeJson } from '@/modules/core/storage';

import type { Endorsement } from './types';

/**
 * The pilot's received endorsements, every school included. A full copy (wording and signature)
 * is kept on the phone so they can be shown offline, e.g. at a checkride or ramp check.
 */
const CACHE_KEY = 'fe_endorsements_cache';
const SYNCED_AT_KEY = 'fe_endorsements_synced_at';

export async function listReceived(): Promise<{ items: Endorsement[]; fromCache: boolean; syncedAt: string | null }> {
  try {
    const { data } = await api<Endorsement[]>('/endorsements?view=received');
    const syncedAt = new Date().toISOString();
    await writeJson(CACHE_KEY, data);
    await writeJson(SYNCED_AT_KEY, syncedAt);
    return { items: data, fromCache: false, syncedAt };
  } catch {
    return {
      items: await readJson<Endorsement[]>(CACHE_KEY, []),
      fromCache: true,
      syncedAt: await readJson<string | null>(SYNCED_AT_KEY, null),
    };
  }
}

export async function cachedEndorsement(id: number): Promise<Endorsement | null> {
  const items = await readJson<Endorsement[]>(CACHE_KEY, []);
  return items.find((e) => e.id === id) ?? null;
}

export function endorsementDate(e: Endorsement): string {
  const raw = e.date || e.signedAt || e.createdAt;
  if (!raw) return '';
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? raw : d.toLocaleDateString();
}
