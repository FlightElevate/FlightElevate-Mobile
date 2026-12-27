import NetInfo from '@react-native-community/netinfo';
import { useSyncExternalStore } from 'react';

/**
 * Is there internet? One shared answer for the whole app.
 *
 * NetInfo alone can stay on "offline" after a short drop until iOS reports another network change,
 * and its own check depends on a Google address. So when it says offline we ask our own chart
 * server (any answer counts) before believing it, and keep asking until the connection is back.
 */
const PROBE_URL = 'https://tiles.flightelevate.com/';
const PROBE_TIMEOUT_MS = 6000;
/** Between checks: soon while offline; slower once the server answers but NetInfo still says offline. */
const RETRY_OFFLINE_MS = 10000;
const RETRY_ONLINE_MS = 30000;

// Starts as true so nothing is blocked before the first check.
let online = true;
let started = false;
/** NetInfo says there is no internet. */
let doubted = false;
let probing = false;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function set(next: boolean) {
  if (online === next) return;
  online = next;
  listeners.forEach((l) => l());
}

async function serverAnswers(): Promise<boolean> {
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), PROBE_TIMEOUT_MS);
  try {
    await fetch(`${PROBE_URL}?t=${Date.now()}`, { method: 'HEAD', cache: 'no-store', signal: abort.signal });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

async function probe() {
  clearTimeout(timer);
  if (probing) return;
  probing = true;
  const ok = await serverAnswers();
  probing = false;
  if (!doubted) return; // NetInfo came back online meanwhile.
  set(ok);
  timer = setTimeout(() => void probe(), ok ? RETRY_ONLINE_MS : RETRY_OFFLINE_MS);
}

function start() {
  if (started) return;
  started = true;
  NetInfo.addEventListener((state) => {
    doubted = state.isConnected === false || state.isInternetReachable === false;
    if (doubted) {
      void probe();
    } else {
      clearTimeout(timer);
      set(true);
    }
  });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  start();
  return () => {
    listeners.delete(listener);
  };
}

/** true while the device has internet. */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribe, () => online, () => true);
}
