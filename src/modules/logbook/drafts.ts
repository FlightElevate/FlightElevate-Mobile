import { api, ApiError } from '@/modules/core/api';
import { readJson, writeJson } from '@/modules/core/storage';

import type { ImportWarning, LogbookEntry } from './types';

/**
 * Flights imported on the website (CSV from another app, or photos of a paper logbook) arrive as
 * drafts. The phone can't import, but the pilot can review drafts here: they are labelled, left out
 * of totals and exports, and confirmed (or a possible duplicate resolved) one at a time.
 * Same rules as the backend: a draft only counts once confirmed.
 */

const CACHE_KEY = 'fe_logbook_cache';
const DUPLICATE = 'possible_duplicate';

/** An unconfirmed import. Status 'draft' alone is also used for instructor copies, so check the source too. */
export function isImportDraft(e: LogbookEntry): boolean {
  if (typeof e.is_draft === 'boolean') return e.is_draft;
  return e.status === 'draft' && !!e.import_source;
}

/** Entries that count: everything except unconfirmed imports. */
export function confirmedOnly(entries: LogbookEntry[]): LogbookEntry[] {
  return entries.filter((e) => !isImportDraft(e));
}

export function sourceLabel(source: string | null | undefined): string {
  switch (source) {
    case 'csv:foreflight':
      return 'ForeFlight';
    case 'csv:logten':
      return 'LogTen';
    case 'csv:myflightbook':
      return 'MyFlightbook';
    case 'csv:generic':
      return 'spreadsheet';
    case 'image':
      return 'logbook photo';
    default:
      return 'import';
  }
}

/** The open "possible duplicate" flag, if any. */
export function openDuplicate(e: LogbookEntry): ImportWarning | null {
  return (e.import_warnings ?? []).find((w) => w?.code === DUPLICATE && !w.resolved) ?? null;
}

/** Other notes from the importer (e.g. a value it couldn't read), duplicate flags left out. */
export function otherWarnings(e: LogbookEntry): string[] {
  return (e.import_warnings ?? [])
    .filter((w) => w && w.code !== DUPLICATE && w.message)
    .map((w) => String(w.message));
}

/** What a refused confirm needs, in one sentence (the backend lists every field that must be fixed). */
export function problemText(e: unknown): string {
  if (e instanceof ApiError) {
    const d = e.details as Record<string, unknown> | null;
    const parts: string[] = [];
    if (d && typeof d === 'object' && e.status === 422) {
      for (const v of Object.values(d)) {
        if (typeof v === 'string') parts.push(v);
        else if (Array.isArray(v) && typeof v[0] === 'string') parts.push(v[0]);
      }
    }
    return parts.length > 0 ? parts.join(' ') : e.message;
  }
  return 'Something went wrong. Please try again.';
}

async function patchCache(id: number, fn: (e: LogbookEntry) => LogbookEntry | null): Promise<void> {
  const items = await readJson<LogbookEntry[]>(CACHE_KEY, []);
  const next: LogbookEntry[] = [];
  for (const e of items) {
    if (e.id !== id) next.push(e);
    else {
      const changed = fn(e);
      if (changed) next.push(changed);
    }
  }
  await writeJson(CACHE_KEY, next);
}

/** Confirm a draft: it becomes a normal entry and counts. Needs a connection (the free-hours limit is checked there). */
export async function confirmDraft(id: number): Promise<void> {
  const { data } = await api<{ status: string; confirmed_at: string }>(`/logbooks/${id}/confirm`, { method: 'POST' });
  await patchCache(id, (e) => ({ ...e, is_draft: false, status: data?.status ?? 'completed', confirmed_at: data?.confirmed_at ?? null }));
}

export type DuplicateAction = 'keep_both' | 'merge' | 'discard';

/**
 * Decide on a possible duplicate:
 *  - keep_both: a separate flight; the draft stays and can be confirmed.
 *  - merge:     empty fields of the existing entry are filled from the import; the import goes away.
 *  - discard:   the import goes away; the existing entry stays as it is.
 */
export async function resolveDuplicate(id: number, action: DuplicateAction): Promise<void> {
  await api(`/logbooks/${id}/duplicate`, { method: 'POST', body: { action } });
  // keep_both: the flag is resolved; the next sync brings the server's copy, but show it now.
  await patchCache(id, (e) =>
    action === 'keep_both'
      ? { ...e, import_warnings: (e.import_warnings ?? []).map((w) => (w?.code === DUPLICATE ? { ...w, resolved: 'kept_both' } : w)) }
      : null,
  );
}
