// Data for the planner's aircraft: the aircraft lists, and weight and balance for a school aircraft
// (its active profile, kept on the phone for offline, and the server's calculation of the load).
import { useEffect, useMemo, useRef, useState } from 'react';

import { listMyAircraft, listSchoolAircraft } from '@/modules/aircraft/api';
import { useAuth } from '@/modules/auth/AuthContext';
import { api, errorText } from '@/modules/core/api';
import { readJson, writeJson } from '@/modules/core/storage';

import { personalPick, schoolPick, wbBody, type AircraftPick, type AircraftRef, type FuelGal, type WbBody, type WbLoad, type WbRevision } from './aircraft';

/** The school's aircraft and the pilot's own (the last copy on the phone when offline). */
export function useAircraftPicks(): { school: AircraftPick[]; personal: AircraftPick[]; loading: boolean } {
  const { user } = useAuth();
  const hasSchool = Boolean(user?.organization_id);
  const [picks, setPicks] = useState<{ school: AircraftPick[]; personal: AircraftPick[]; loading: boolean }>({ school: [], personal: [], loading: true });
  useEffect(() => {
    let live = true;
    Promise.all([listSchoolAircraft(hasSchool).catch(() => []), listMyAircraft().catch(() => ({ items: [] }))]).then(([s, m]) => {
      if (!live) return;
      setPicks({
        school: s.map((a) => schoolPick(a)).filter((a) => a.id && (a.status || '').toLowerCase() !== 'inactive'),
        personal: m.items.map((a) => personalPick(a)).filter((a) => a.id),
        loading: false,
      });
    });
    return () => {
      live = false;
    };
  }, [hasSchool]);
  return picks;
}

export type WbResult = {
  within_limits: boolean;
  units?: { weight?: string; arm?: string };
  conditions?: Record<string, { weight?: number | null; cg?: number | null; moment?: number | null } | undefined>;
  checks?: { code: string; condition?: string; label: string; passed: boolean; actual?: number | null; limit?: number | null; unit?: string; forward_limit?: number | null; aft_limit?: number | null }[];
};

export type PlannerWb = {
  status: 'none' | 'loading' | 'error' | 'noProfile' | 'ready';
  revision?: WbRevision;
  /** The profile came from the phone's copy (offline). */
  cached?: boolean;
  body?: WbBody | null;
  result: WbResult | null;
  error: string;
  calculating: boolean;
};

const profileKey = (base: string) => `fe_wb_profile_${base.replace(/\W+/g, '_')}`;
const orgQuery = (org: number | null) => (org ? `?organization_id=${encodeURIComponent(org)}` : '');

/**
 * Weight and balance for a school aircraft picked in the plan.
 *   ref      plan.aircraft.ref
 *   load     plan.fuel.wb
 *   fuelGal  { fob, taxi, trip } from the plan's fuel
 */
export function usePlannerWb(ref: AircraftRef | null | undefined, load: WbLoad | undefined, fuelGal: FuelGal): PlannerWb {
  // A school aircraft's profile belongs to the school; a pilot's own aircraft has its own
  // (/pilot-aircraft/{id}/weight-balance, set up on the website under My aircraft).
  const kind = ref?.kind ?? null;
  const aircraftId = kind === 'school' || kind === 'personal' ? ref!.id : null;
  const org = kind === 'school' ? (ref?.organizationId ?? null) : null;
  const base = kind === 'personal' ? `/pilot-aircraft/${aircraftId}/weight-balance` : `/weight-balance/aircraft/${aircraftId}`;
  const [profile, setProfile] = useState<{ status: PlannerWb['status']; revision?: WbRevision; cached?: boolean; error?: string }>({ status: 'none' });
  const [calc, setCalc] = useState<{ result: WbResult | null; error: string; calculating: boolean }>({ result: null, error: '', calculating: false });
  const requestNo = useRef(0);

  useEffect(() => {
    if (!aircraftId) {
      setProfile({ status: 'none' });
      return undefined;
    }
    let live = true;
    setProfile({ status: 'loading' });
    (async () => {
      const saved = await readJson<WbRevision | null>(profileKey(base), null);
      if (live && saved) setProfile({ status: 'ready', revision: saved, cached: true });
      try {
        const { data } = await api<{ active: WbRevision | null }>(`${base}${kind === 'personal' ? '' : '/profile'}${orgQuery(org)}`);
        if (!live) return;
        if (data?.active) {
          await writeJson(profileKey(base), data.active);
          setProfile({ status: 'ready', revision: data.active, cached: false });
        } else {
          await writeJson(profileKey(base), null);
          // A pilot's own aircraft without a profile simply plans with the typed weights.
          setProfile({ status: kind === 'personal' ? 'none' : 'noProfile' });
        }
      } catch (e) {
        if (live && !saved) setProfile(kind === 'personal' ? { status: 'none' } : { status: 'error', error: errorText(e) });
      }
    })();
    return () => {
      live = false;
    };
  }, [aircraftId, org, base, kind]);

  const revision = profile.status === 'ready' ? profile.revision : undefined;
  const body = useMemo(() => (revision ? wbBody(revision, load, fuelGal) : null), [revision, load, fuelGal]);
  const bodyKey = body ? JSON.stringify(body) : '';

  useEffect(() => {
    if (!revision || !bodyKey || !aircraftId) {
      setCalc({ result: null, error: '', calculating: false });
      return undefined;
    }
    const no = ++requestNo.current;
    const timer = setTimeout(async () => {
      setCalc((c) => ({ ...c, calculating: true }));
      try {
        const { data } = await api<{ result: WbResult }>(`${base}/preview${orgQuery(org)}`, { method: 'POST', body: JSON.parse(bodyKey) });
        if (no === requestNo.current) setCalc({ result: data?.result ?? null, error: '', calculating: false });
      } catch (e) {
        if (no === requestNo.current) setCalc({ result: null, error: errorText(e), calculating: false });
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [revision, bodyKey, aircraftId, org, base]);

  return { status: profile.status, revision, cached: profile.cached, body, ...calc, error: calc.error || profile.error || '' };
}
