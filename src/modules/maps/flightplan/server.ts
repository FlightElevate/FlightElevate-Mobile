// Saved flight plans on the FlightElevate backend (/flight-plans). Plans follow the user between
// devices; the copy on this phone stays as the fallback. Port of the website's
// modules/map/flightplan/server.js (+ the serverPlan helpers its tests describe).
import { api, ApiError } from '@/modules/core/api';

import type { FlightPlanState, SavedFlight } from './flightPlan';

/** A saved plan as the backend lists it (fields beyond id are optional). */
export type ServerPlanSummary = {
  id: number | string;
  name?: string | null;
  departure?: string | null;
  destination?: string | null;
  updated_at?: string | null;
  plan?: unknown;
};

/**
 * The plan as the backend stores it (the website's format): without this phone's own ids, with the
 * departure and destination as `from` / `to` and `route` holding only what is between them.
 */
export function toServerPlan(plan: FlightPlanState): Record<string, unknown> {
  const { id: _id, serverId: _serverId, route, ...rest } = plan;
  void _id;
  void _serverId;
  const wps = plan.waypoints;
  const from = wps[0] ?? null;
  const to = wps.length > 1 ? (wps.at(-1) ?? null) : null;
  const between = String(route || '')
    .split(/\s+/)
    .filter(Boolean)
    .filter((w, i, all) => !((i === 0 && from && w === from.ident) || (i === all.length - 1 && to && w === to.ident)));
  return { ...rest, from, to, route: between.join(' ') };
}

export type FlightListItem = {
  id: string;
  name: string;
  savedAt: string;
  /** Set for plans that exist only on the server (saved on another device). */
  remote?: boolean;
  serverId?: number | string;
  plan?: FlightPlanState;
};

/** This phone's saved flights plus the server's ones that are not here yet, newest first. */
export function mergeFlights(local: readonly SavedFlight[], remote: readonly ServerPlanSummary[]): FlightListItem[] {
  const known = new Set(local.map((f) => f.plan?.serverId).filter((v) => v != null).map(String));
  const items: FlightListItem[] = local.map((f) => ({ id: f.id, name: f.name, savedAt: f.savedAt, serverId: f.plan?.serverId, plan: f.plan }));
  for (const r of remote) {
    if (known.has(String(r.id))) continue;
    items.push({
      id: `s${r.id}`,
      name: r.name || [r.departure, r.destination].filter(Boolean).join(' → ') || 'Flight',
      savedAt: r.updated_at || '',
      remote: true,
      serverId: r.id,
    });
  }
  return items.sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
}

export async function listServerPlans(): Promise<ServerPlanSummary[]> {
  const { data } = await api<ServerPlanSummary[]>('/flight-plans');
  return Array.isArray(data) ? data : [];
}

export async function getServerPlan(id: number | string): Promise<ServerPlanSummary> {
  return (await api<ServerPlanSummary>(`/flight-plans/${encodeURIComponent(String(id))}`)).data;
}

// Creates the plan the first time, then adds revisions. Returns the server's record.
export async function saveServerPlan(plan: FlightPlanState, { aircraftId = null, pilotAircraftId = null }: { aircraftId?: number | string | null; pilotAircraftId?: number | string | null } = {}): Promise<ServerPlanSummary> {
  const body = { plan: toServerPlan(plan), aircraft_id: aircraftId, pilot_aircraft_id: pilotAircraftId };
  if (plan.serverId != null) {
    try {
      return (await api<ServerPlanSummary>(`/flight-plans/${encodeURIComponent(String(plan.serverId))}`, { method: 'PUT', body })).data;
    } catch (e) {
      // Deleted on another device: save it again as a new plan.
      if (!(e instanceof ApiError) || e.status !== 404) throw e;
    }
  }
  return (await api<ServerPlanSummary>('/flight-plans', { method: 'POST', body })).data;
}

export async function deleteServerPlan(id: number | string): Promise<void> {
  await api<unknown>(`/flight-plans/${encodeURIComponent(String(id))}`, { method: 'DELETE' });
}
