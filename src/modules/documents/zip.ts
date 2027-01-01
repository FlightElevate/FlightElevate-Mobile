import { Zip, ZipPassThrough } from 'fflate';

export type ZipEntry = { name: string; read: () => Promise<Uint8Array> };

/** Zip entries one at a time, handing each piece to `write`, so only one document is in memory. */
export async function writeZip(entries: ZipEntry[], write: (bytes: Uint8Array) => void): Promise<void> {
  let failed: Error | null = null;
  const zip = new Zip((err, data) => {
    if (err) failed = err;
    else write(data);
  });
  for (const entry of entries) {
    const bytes = await entry.read();
    // Stored, not compressed: PDFs and photos already are.
    const part = new ZipPassThrough(entry.name);
    zip.add(part);
    part.push(bytes, true);
    if (failed) throw failed;
  }
  zip.end();
  if (failed) throw failed;
}

/** A readable file name for each document, never the same twice. */
export function exportNames(docs: { title: string; file: string }[]): string[] {
  const used = new Set<string>();
  return docs.map(({ title, file }) => {
    const ext = file.slice(file.lastIndexOf('.'));
    const base = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 80) || 'Document';
    let name = `${base}${ext}`;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n})${ext}`;
    used.add(name.toLowerCase());
    return name;
  });
}
