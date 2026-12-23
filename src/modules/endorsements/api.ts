import { api, ApiError } from '@/modules/core/api';
import { readJson, writeJson } from '@/modules/core/storage';
import { csvText, shareCsv } from '@/modules/logbook/export';

import type { Endorsement, EndorsementAccess, EndorsementView, NewEndorsement, Person } from './types';

/**
 * The pilot's own endorsements (received, every school included), and for instructors the requests
 * waiting for them and the ones they gave. Full copies (wording and signature) are kept on the phone
 * so they can be shown offline, e.g. at a checkride or ramp check. The school's list is not kept:
 * it is other people's records.
 */
const KEYS: Record<Exclude<EndorsementView, 'org'>, { cache: string; synced: string }> = {
  received: { cache: 'fe_endorsements_cache', synced: 'fe_endorsements_synced_at' },
  given: { cache: 'fe_endorsements_given_cache', synced: 'fe_endorsements_given_synced_at' },
  requests: { cache: 'fe_endorsements_requests_cache', synced: 'fe_endorsements_requests_synced_at' },
};
/** The school list as last loaded, only while the app is open. */
let orgItems: Endorsement[] = [];

export type EndorsementList = { items: Endorsement[]; fromCache: boolean; syncedAt: string | null; error?: string };

export async function listEndorsements(view: EndorsementView): Promise<EndorsementList> {
  const keys = view === 'org' ? null : KEYS[view];
  try {
    const { data } = await api<Endorsement[]>(`/endorsements?view=${view}`);
    const syncedAt = new Date().toISOString();
    if (keys) {
      await writeJson(keys.cache, data);
      await writeJson(keys.synced, syncedAt);
    } else {
      orgItems = data;
    }
    return { items: data, fromCache: false, syncedAt };
  } catch (e) {
    const error = e instanceof ApiError ? e.message : 'Could not load endorsements.';
    if (!keys) return { items: [], fromCache: true, syncedAt: null, error };
    return {
      items: await readJson<Endorsement[]>(keys.cache, []),
      fromCache: true,
      syncedAt: await readJson<string | null>(keys.synced, null),
      error,
    };
  }
}

export async function cachedEndorsement(id: number, view: EndorsementView = 'received'): Promise<Endorsement | null> {
  const items = view === 'org' ? orgItems : await readJson<Endorsement[]>(KEYS[view].cache, []);
  return items.find((e) => e.id === id) ?? null;
}

/** What this user may do. The server decides (role at the school, or a CFI / CFII / MEI certificate). */
export async function endorsementAccess(): Promise<EndorsementAccess | null> {
  try {
    return (await api<EndorsementAccess>('/endorsements/access')).data;
  } catch {
    return null;
  }
}

export async function createEndorsement(body: NewEndorsement): Promise<Endorsement> {
  return (await api<Endorsement>('/endorsements', { method: 'POST', body, timeoutMs: 30000 })).data;
}

export async function signRequest(id: number, body: { instructorCert: string; instructorExp: string; signature: string; date: string }): Promise<void> {
  await api(`/endorsements/${id}/sign`, { method: 'POST', body, timeoutMs: 30000 });
}

export async function declineRequest(id: number): Promise<void> {
  await api(`/endorsements/${id}/decline`, { method: 'POST', body: {} });
}

/** The signature saved on the website (Settings, Signature), when it is switched on. */
export async function savedSignature(): Promise<string | null> {
  try {
    const { data } = await api<{ image?: string; enabled?: boolean }>('/settings/signature');
    return data?.enabled && data.image ? data.image : null;
  } catch {
    return null;
  }
}

type SchoolUser = Person & { certificate_level?: string | null };
const TEACHES = ['CFI', 'CFII', 'MEI'];
const teaches = (u: SchoolUser) => (u.certificate_level ?? '').split(',').some((x) => TEACHES.includes(x.trim().toUpperCase()));

async function usersWithRole(role: string): Promise<SchoolUser[]> {
  const { data } = await api<SchoolUser[] | { data: SchoolUser[] }>(`/users?role=${role}&per_page=1000`);
  return Array.isArray(data) ? data : (data?.data ?? []);
}

/** The same people the website offers: students and admins as pilots; instructors and admins who teach. */
export async function schoolPeople(needPilots: boolean): Promise<{ pilots: Person[]; instructors: Person[] }> {
  const [students, instructors, admins] = await Promise.all([
    needPilots ? usersWithRole('Student') : Promise.resolve([]),
    usersWithRole('Instructor'),
    usersWithRole('Admin').catch(() => []),
  ]);
  const merge = (a: SchoolUser[], b: SchoolUser[]): Person[] => {
    const map = new Map([...a, ...b].map((u) => [u.id, { id: u.id, name: u.name }]));
    return [...map.values()].sort((x, y) => x.name.localeCompare(y.name));
  };
  return { pilots: needPilots ? merge(students, admins) : [], instructors: merge(instructors, admins.filter(teaches)) };
}

/** The signer's own certificate number and expiration, remembered so they aren't typed every time. */
const CERT_KEY = 'fe_endorsement_cert';
export type SignerCert = { cert: string; exp: string };
export const rememberedCert = () => readJson<SignerCert>(CERT_KEY, { cert: '', exp: '' });
export const rememberCert = (c: SignerCert) => writeJson(CERT_KEY, c);

/** Today as the website writes it on an endorsement, e.g. "December 23, 2026". */
export const longToday = () => new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

const pad = (n: number) => String(n).padStart(2, '0');
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The website's endorsement CSV: same columns, same order (endorsementExport.js). */
export function endorsementsCsv(items: Endorsement[]): string {
  const header = [
    'Date', 'Pilot', 'Code', 'Endorsement', 'FAR Reference', 'Type', 'Status',
    'Instructor', 'Instructor Certificate #', 'Certificate Expires', 'Signed By', 'Issued Under',
    'Endorsement Text',
  ];
  const status: Record<string, string> = { signed: 'Signed', pending: 'Pending', declined: 'Declined' };
  const rows = items.map((r) => {
    const signed = r.status === 'signed';
    const created = r.createdAt ? new Date(r.createdAt) : null;
    return [
      created && !Number.isNaN(created.getTime()) ? isoDay(created) : (r.date ?? ''),
      r.pilotName, r.code, r.title, r.far, r.category,
      status[r.status] ?? r.status,
      signed ? r.instructorName : r.requestedInstructorName ? `Requested: ${r.requestedInstructorName}` : '',
      signed ? r.instructorCert : '',
      signed ? r.instructorExp : '',
      signed ? (r.guestSigner ? 'Guest instructor' : 'Instructor account') : '',
      r.orgName,
      signed ? (r.text ?? '').replace(/\s*\n\s*/g, ' ') : '',
    ];
  });
  return csvText([header, ...rows]);
}

export const exportEndorsements = (items: Endorsement[], view: EndorsementView) =>
  shareCsv(`endorsements_${view}_${isoDay(new Date())}.csv`, endorsementsCsv(items), 'Export endorsements');

export function endorsementDate(e: Endorsement): string {
  const raw = e.date || e.signedAt || e.createdAt;
  if (!raw) return '';
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? raw : d.toLocaleDateString();
}
