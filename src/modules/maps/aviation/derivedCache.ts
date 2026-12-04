// Small, ready-to-use indexes built from the big saved aviation files and kept on the device.
//
// The map draws the big GeoJSON files natively (MapLibre reads them from disk), but search and
// the route parser need them in JavaScript. Parsing ~10 MB of GeoJSON on the JS thread freezes
// typing for seconds, so the first time we build a compact index (plain arrays, a fraction of
// the size) and save it next to the source files. Later loads read only the compact file. The
// index is rebuilt automatically when a source file changes (size or modification time).
import { Directory, File, Paths } from 'expo-file-system';

const dir = () => new Directory(Paths.document, 'aviation');

/** Let the screen update (touches, typing, animations) between heavy steps. */
export const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function stampOf(sources: string[]): string | null {
  const parts: string[] = [];
  for (const name of sources) {
    const f = new File(dir(), name);
    if (!f.exists) return null;
    parts.push(`${name}:${f.size ?? 0}:${f.modificationTime ?? 0}`);
  }
  return parts.join('|');
}

/**
 * The compact index `name`, built by `build` from the saved `sources` (file names in
 * Documents/aviation). Saved only when every source file exists, so a website fallback is
 * never cached as if it were the device copy.
 */
export async function derived<T>(name: string, sources: string[], build: () => Promise<T>): Promise<T> {
  const stamp = stampOf(sources);
  const file = new File(dir(), `${name}.json`);
  if (stamp && file.exists) {
    try {
      const saved = JSON.parse(await file.text()) as { stamp: string; data: T };
      if (saved?.stamp === stamp) return saved.data;
    } catch {
      // Damaged: rebuild below.
    }
  }
  await yieldToUi();
  const data = await build();
  if (stamp) {
    try {
      dir().create({ intermediates: true, idempotent: true });
      file.write(JSON.stringify({ stamp, data }));
    } catch {
      // Not saved; built again next time.
    }
  }
  return data;
}
