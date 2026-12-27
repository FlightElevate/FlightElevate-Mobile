// FAA preferred IFR routes between airport pairs, from the website's files built by
// `npm run map:prefroutes` (aviation/routes/<2 letters>.json). Each file is saved on the phone the
// first time an airport in it is planned and refreshed after 7 days, like the procedures.
// In development builds, a file the website doesn't have yet is also looked for on the local
// website dev server (localhost:5173), so new data can be tried before it is published.
import { Directory, File, Paths } from 'expo-file-system';

import { WEB_URL } from '@/config';

import { hasCountry } from '../countries';
import { prefRouteFromRow, type PrefRoute } from './recommend';

type Shard = Record<string, string[][]>;

const MAX_AGE_MS = 7 * 24 * 3600 * 1000;
const DEV_URL = 'http://localhost:5173';
const dir = () => new Directory(Paths.document, 'aviation', 'routes');
const shards = new Map<string, Promise<Shard>>();

async function download(key: string): Promise<string | null> {
  const bases = __DEV__ ? [WEB_URL, DEV_URL] : [WEB_URL];
  for (const base of bases) {
    try {
      const res = await fetch(`${base}/aviation/routes/${key}.json`);
      const type = res.headers.get('content-type') || '';
      // A missing file on the website can come back as its HTML page: not data.
      if (res.ok && !/html/i.test(type)) return await res.text();
    } catch {
      // try the next one
    }
  }
  return null;
}

async function fetchShard(key: string): Promise<Shard> {
  const file = new File(dir(), `${key}.json`);
  let saved: Shard | null = null;
  try {
    if (file.exists) {
      saved = JSON.parse(await file.text()) as Shard;
      if (Date.now() - (file.modificationTime ?? 0) < MAX_AGE_MS) return saved;
    }
  } catch {
    saved = null;
  }
  const text = await download(key);
  if (!text) return saved ?? {};
  try {
    const body = JSON.parse(text) as Shard;
    try {
      if (!dir().exists) dir().create({ intermediates: true });
      file.write(text);
    } catch {
      // Not saved: still usable now.
    }
    return body;
  } catch {
    return saved ?? {};
  }
}

function loadShard(key: string): Promise<Shard> {
  let p = shards.get(key);
  if (!p) {
    p = fetchShard(key).then((s) => {
      if (!Object.keys(s).length) shards.delete(key); // try again later
      return s;
    });
    shards.set(key, p);
  }
  return p;
}

/** FAA identifier the file uses: KMIA -> MIA, PANC -> ANC, MIA -> MIA. */
const faaId = (ident: string) => (/^[KP][A-Z0-9]{3}$/.test(ident) ? ident.slice(1) : ident);

/** Preferred routes from one airport to another (empty when there are none, or the file can't be had). */
export async function loadPrefRoutes(from: string | null | undefined, to: string | null | undefined): Promise<PrefRoute[]> {
  if (!hasCountry('US')) return [];
  const a = String(from || '').toUpperCase();
  const b = String(to || '').toUpperCase();
  if (!/^[A-Z0-9]{3,4}$/.test(a) || !/^[A-Z0-9]{3,4}$/.test(b)) return [];
  const orig = faaId(a);
  const dest = faaId(b);
  const shard = await loadShard(orig.slice(0, 2));
  const rows = shard[orig] || shard[a] || [];
  return rows.filter((r) => r[0] === dest || r[0] === b).map(prefRouteFromRow);
}
