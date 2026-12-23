import { File } from 'expo-file-system';

import { api, ApiError } from '@/modules/core/api';
import { readJson, writeJson } from '@/modules/core/storage';

import type { PilotAircraft, PilotAircraftInput, SchoolAircraft, SchoolAircraftChanges, SchoolAircraftDetail, SchoolLocation } from './types';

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
    // The school took away "view aircraft": the phone's copy goes too.
    if (e instanceof ApiError && e.status === 403) {
      await writeJson(SCHOOL_KEY, []);
      return [];
    }
    return readJson<SchoolAircraft[]>(SCHOOL_KEY, []);
  }
}

/** The phone's copy of one school aircraft (from the last fleet list). Works offline. */
export async function cachedSchoolAircraft(id: number): Promise<SchoolAircraft | null> {
  return (await readJson<SchoolAircraft[]>(SCHOOL_KEY, [])).find((a) => a.id === id) ?? null;
}

/** One school aircraft with its squawks, straight from the server. */
export async function fetchSchoolAircraft(id: number): Promise<SchoolAircraftDetail> {
  const { data } = await api<SchoolAircraftDetail>(`/aircraft/${id}`);
  return data;
}

/** Saves changes to a school aircraft. Needs "edit aircraft" at the school; the server checks it. */
export async function updateSchoolAircraft(id: number, changes: SchoolAircraftChanges): Promise<void> {
  await api(`/aircraft/${id}`, { method: 'PUT', body: changes });
}

/** The server's limit for an aircraft picture (JPEG, PNG or GIF). */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Replaces the picture. A form can only be read by the server in a POST, so PUT goes in _method (like the website). */
export async function uploadSchoolAircraftImage(id: number, uri: string): Promise<void> {
  const form = new FormData();
  form.append('_method', 'PUT');
  form.append('image_file', new File(uri) as unknown as Blob);
  await api(`/aircraft/${id}`, { method: 'POST', body: form, timeoutMs: 60000 });
}

/** The school's locations this user may pick from. */
export async function listLocations(): Promise<SchoolLocation[]> {
  const { data } = await api<SchoolLocation[]>('/locations');
  return Array.isArray(data) ? data : [];
}

export function aircraftLabel(a: { registration?: string | null; make?: string | null; model?: string | null; name?: string }): string {
  const what = [a.make, a.model].filter(Boolean).join(' ') || a.name || '';
  return [a.registration, what].filter(Boolean).join(' · ');
}
