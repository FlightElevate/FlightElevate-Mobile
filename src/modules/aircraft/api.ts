import { api } from '@/modules/core/api';
import { readJson, writeJson } from '@/modules/core/storage';

import type { PilotAircraft, PilotAircraftInput, SchoolAircraft } from './types';

const MINE_KEY = 'fe_aircraft_cache';
const SCHOOL_KEY = 'fe_school_aircraft_cache';

/** The pilot's own aircraft. Offline: the last copy on the phone. */
export async function listMyAircraft(): Promise<{ items: PilotAircraft[]; fromCache: boolean }> {
  try {
    const { data } = await api<PilotAircraft[]>('/pilot-aircraft');
    await writeJson(MINE_KEY, data);
    return { items: data, fromCache: false };
  } catch (e) {
    return { items: await readJson<PilotAircraft[]>(MINE_KEY, []), fromCache: true };
  }
}

export async function createAircraft(input: Partial<PilotAircraftInput>): Promise<PilotAircraft> {
  const { data } = await api<PilotAircraft>('/pilot-aircraft', { method: 'POST', body: input });
  return data;
}

export async function updateAircraft(id: number, input: Partial<PilotAircraftInput>): Promise<PilotAircraft> {
  const { data } = await api<PilotAircraft>(`/pilot-aircraft/${id}`, { method: 'PUT', body: input });
  return data;
}

export async function deleteAircraft(id: number): Promise<void> {
  await api(`/pilot-aircraft/${id}`, { method: 'DELETE' });
}

/**
 * The fleet of the pilot's current school (empty without a school). When the pilot leaves the
 * school this list becomes empty and the phone's copy is replaced; past logbook entries keep
 * their own aircraft details.
 */
export async function listSchoolAircraft(hasSchool: boolean): Promise<SchoolAircraft[]> {
  if (!hasSchool) {
    await writeJson(SCHOOL_KEY, []);
    return [];
  }
  try {
    const { data } = await api<SchoolAircraft[] | { data: SchoolAircraft[] }>('/aircraft?per_page=200');
    const items = Array.isArray(data) ? data : (data?.data ?? []);
    await writeJson(SCHOOL_KEY, items);
    return items;
  } catch (e) {
    return readJson<SchoolAircraft[]>(SCHOOL_KEY, []);
  }
}

export function aircraftLabel(a: { registration?: string | null; make?: string | null; model?: string | null; name?: string }): string {
  const what = [a.make, a.model].filter(Boolean).join(' ') || a.name || '';
  return [a.registration, what].filter(Boolean).join(' · ');
}
