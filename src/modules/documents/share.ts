import { Directory, File, FileMode, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { toIso } from './kinds';
import { documentFile, mimeTypeOf } from './store';
import type { PersonalDocument } from './types';
import { exportNames, writeZip } from './zip';

const withFile = (docs: PersonalDocument[]) => docs.filter((d): d is PersonalDocument & { file: string } => !!d.file);

/** Copies made for the share sheet. Cleared before each share and when My Documents opens. */
const shareFolder = () => new Directory(Paths.cache, 'shared-documents');

export function clearSharedCopies() {
  try {
    if (shareFolder().exists) shareFolder().delete();
  } catch {
    // Tried again next time; the phone also empties its cache by itself.
  }
}

function cacheFile(name: string): File {
  clearSharedCopies();
  shareFolder().create({ intermediates: true, idempotent: true });
  return new File(shareFolder(), name);
}

async function share(file: File, mimeType: string, dialogTitle: string, UTI?: string) {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  await Sharing.shareAsync(file.uri, { mimeType, UTI, dialogTitle });
}

function existing(userId: number, doc: PersonalDocument): File {
  const file = documentFile(userId, doc);
  if (!file?.exists) throw new Error(`The file for "${doc.title}" is not on this phone.`);
  return file;
}

/** Opens the phone's own viewer: Quick Look on iPhone, the pilot's PDF or photo app on Android. */
export async function viewDocument(userId: number, doc: PersonalDocument): Promise<void> {
  const file = existing(userId, doc);
  const options = { mimeType: mimeTypeOf(file.name) };
  if (!(await file.canPreview(options))) throw new Error('No app on this phone can open this kind of file. Use Share to send it to one that can.');
  await file.preview({ ...options, title: doc.title });
}

/** Share one document, under its title instead of the stored name. */
export async function shareDocument(userId: number, doc: PersonalDocument): Promise<void> {
  const file = existing(userId, doc);
  const [name] = exportNames([{ title: doc.title, file: file.name }]);
  const copy = cacheFile(name);
  file.copySync(copy);
  await share(copy, mimeTypeOf(name), doc.title);
}

/** All files in one zip, then the share sheet (Files, Drive, AirDrop, email). */
export async function exportAll(userId: number, docs: PersonalDocument[]): Promise<void> {
  const list = withFile(docs);
  const files = list.map((d) => existing(userId, d)); // stop before writing if one is missing
  const names = exportNames(list);
  const zip = cacheFile(`My-Documents-${toIso(new Date())}.zip`);
  zip.create();
  const handle = zip.open(FileMode.WriteOnly);
  try {
    await writeZip(
      files.map((file, i) => ({ name: names[i], read: () => file.bytes() })),
      (bytes) => handle.writeBytesSync(bytes),
    );
  } catch (e) {
    handle.close();
    zip.delete();
    throw e;
  }
  handle.close();
  await share(zip, 'application/zip', 'Export my documents', 'public.zip-archive');
}
