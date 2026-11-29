import { ApiError } from '@/modules/core/api';
import { readJson, writeJson } from '@/modules/core/storage';

import { createEntry, patchCachedEntry, updateEntry } from './api';
import type { NewEntry, QueuedEntry } from './types';

/**
 * Changes made without internet wait here and are sent, in order, when the phone is back online:
 * new flights ("create") and edits of existing entries ("update"). The backend stays the source
 * of truth; a refused change stays in the queue with the reason so it is never lost silently.
 */
const KEY = 'fe_logbook_queue';

const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export function getQueue(): Promise<QueuedEntry[]> {
  return readJson<QueuedEntry[]>(KEY, []);
}

async function save(queue: QueuedEntry[]) {
  await writeJson(KEY, queue);
}

export async function enqueue(entry: NewEntry): Promise<void> {
  const queue = await getQueue();
  queue.push({ localId: newId(), kind: 'create', entry, createdAt: new Date().toISOString() });
  await save(queue);
}

/** Change a new flight that hasn't been sent yet. */
export async function replaceQueuedEntry(localId: string, entry: NewEntry): Promise<void> {
  const queue = await getQueue();
  await save(queue.map((q) => (q.localId === localId && q.kind !== 'update' ? { ...q, entry, error: null } : q)));
}

/** Edit of an existing entry while offline. Several edits of one entry become one. */
export async function enqueueUpdate(id: number, changes: Partial<NewEntry>, label: string): Promise<void> {
  const queue = await getQueue();
  const existing = queue.find((q) => q.kind === 'update' && q.id === id);
  if (existing && existing.kind === 'update') {
    existing.changes = { ...existing.changes, ...changes };
    existing.label = label;
    existing.error = null;
  } else {
    queue.push({ localId: newId(), kind: 'update', id, changes, label, createdAt: new Date().toISOString() });
  }
  await save(queue);
  await patchCachedEntry(id, changes);
}

export async function removeQueued(localId: string): Promise<void> {
  await save((await getQueue()).filter((q) => q.localId !== localId));
}

export function queuedLabel(q: QueuedEntry): string {
  return q.kind === 'update' ? `Edit: ${q.label}` : `${q.entry.flight_date} · ${q.entry.aircraft_registration ?? 'Aircraft'}`;
}

let flushing = false;

/** Sends what it can. Returns how many were sent. Stops at the first connection problem. */
export async function flushQueue(): Promise<number> {
  if (flushing) return 0;
  flushing = true;
  let sent = 0;
  try {
    const queue = await getQueue();
    const left: QueuedEntry[] = [];
    let stop = false;
    for (const item of queue) {
      if (stop || item.error) {
        left.push(item);
        continue;
      }
      try {
        if (item.kind === 'update') await updateEntry(item.id, item.changes);
        else await createEntry(item.entry);
        sent += 1;
      } catch (e) {
        if (e instanceof ApiError && (e.isOffline || e.status >= 500 || e.status === 401)) {
          stop = true;
          left.push(item);
        } else {
          left.push({ ...item, error: e instanceof ApiError ? e.message : 'Could not be saved.' } as QueuedEntry);
        }
      }
    }
    await save(left);
  } finally {
    flushing = false;
  }
  return sent;
}
