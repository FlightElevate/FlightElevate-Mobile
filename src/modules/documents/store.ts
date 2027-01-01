import { Directory, File, Paths } from 'expo-file-system';

import type { DocumentFields, PersonalDocument } from './types';

/**
 * My Documents on the phone. Each account has its own folder holding its files and index.json.
 * The folder is not in USER_DATA_KEYS on purpose: signing out (or being signed out by the server)
 * must never delete a pilot's only copy. Another account on the same phone uses another folder.
 * Android's backup includes this folder by name: see plugins/withAndroidBackup.js.
 */
const ROOT = 'personal-documents';
const MAX_BYTES = 20 * 1024 * 1024;
const TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const folder = (userId: number) => new Directory(Paths.document, ROOT, `user_${userId}`);
const indexFile = (userId: number) => new File(folder(userId), 'index.json');
const backupIndex = (userId: number) => new File(folder(userId), 'index.bak.json');

const newId = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

async function readIndex(file: File): Promise<PersonalDocument[] | null> {
  if (!file.exists) return null;
  try {
    const list = JSON.parse(await file.text());
    return Array.isArray(list) ? list : null;
  } catch {
    return null;
  }
}

/** Throws when a list exists but can't be read, so a save never replaces it with an empty one. */
export async function listDocuments(userId: number): Promise<PersonalDocument[]> {
  const list = (await readIndex(indexFile(userId))) ?? (await readIndex(backupIndex(userId)));
  if (list) return list;
  if (indexFile(userId).exists || backupIndex(userId).exists) {
    throw new Error('The list of your documents could not be read. Your files are still on this phone. Close the app and try again.');
  }
  return [];
}

/** The previous list is kept next to the new one until the next save. */
function writeIndex(userId: number, list: PersonalDocument[]) {
  const text = JSON.stringify(list);
  const index = indexFile(userId);
  const next = new File(folder(userId), 'index.new.json');
  if (next.exists) next.delete();
  next.create();
  next.writeSync(text);
  if (index.exists) index.copySync(backupIndex(userId), { overwrite: true });
  next.moveSync(index, { overwrite: true });
}

export const documentFile = (userId: number, doc: PersonalDocument): File | null =>
  doc.file ? new File(folder(userId), doc.file) : null;

export const mimeTypeOf = (name: string): string => TYPES[name.slice(name.lastIndexOf('.')).toLowerCase()] ?? 'application/octet-stream';

function extensionOf(file: File): string {
  const fromName = file.extension.toLowerCase();
  if (TYPES[fromName]) return fromName;
  // Android's picker can give a file without a name we can use: go by its type.
  return Object.keys(TYPES).find((ext) => TYPES[ext] === file.type) ?? '';
}

function check(file: File): File {
  if (!extensionOf(file)) throw new Error('Choose a PDF, a photo or a Word document.');
  if (!file.size) throw new Error('This file is empty or could not be read.');
  if (file.size > MAX_BYTES) throw new Error('This file is larger than 20 MB. Choose a smaller one.');
  return file;
}

/** The phone's file picker. Null when the pilot cancels. */
export async function pickFile(): Promise<File | null> {
  const picked = await File.pickFileAsync({ mimeTypes: [...new Set(Object.values(TYPES))] });
  return picked.canceled ? null : check(picked.result);
}

/** The phone's photo library. Null when the pilot cancels. */
export async function pickPhoto(): Promise<File | null> {
  // Loaded here so an older app build without it still opens this screen.
  const picker = await import('expo-image-picker').catch(() => null);
  if (!picker?.launchImageLibraryAsync) throw new Error('Install the latest version of the app to choose a photo.');
  const res = await picker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    quality: 0.8,
    preferredAssetRepresentationMode: picker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  });
  const uri = res.canceled ? null : res.assets[0]?.uri;
  return uri ? check(new File(uri)) : null;
}

/** Add (no `id`) or change a document. `picked` replaces its file; `removeFile` takes the file away. */
export async function saveDocument(
  userId: number,
  fields: DocumentFields,
  { id, picked, removeFile }: { id?: string; picked?: File | null; removeFile?: boolean } = {},
): Promise<void> {
  const list = await listDocuments(userId);
  const old = id ? list.find((d) => d.id === id) : undefined;
  if (id && !old) throw new Error('This document is no longer on this phone.');

  folder(userId).create({ intermediates: true, idempotent: true });
  const now = new Date().toISOString();
  const doc: PersonalDocument = {
    id: old?.id ?? newId(),
    file: old?.file ?? null,
    file_size: old?.file_size ?? 0,
    created_at: old?.created_at ?? now,
    ...fields,
    updated_at: now,
  };

  // The new file is stored first and the old one deleted last, so a failure in between loses nothing.
  let stored: File | null = null;
  if (picked) {
    check(picked);
    stored = new File(folder(userId), `${newId()}${extensionOf(picked)}`);
    picked.copySync(stored);
    if (!stored.exists || !stored.size) throw new Error('The file could not be saved on this phone. Check the free space and try again.');
    doc.file = stored.name;
    doc.file_size = stored.size;
  } else if (removeFile) {
    doc.file = null;
    doc.file_size = 0;
  }

  try {
    writeIndex(userId, old ? list.map((d) => (d.id === doc.id ? doc : d)) : [...list, doc]);
  } catch (e) {
    if (stored?.exists) stored.delete();
    throw e;
  }
  if (old?.file && old.file !== doc.file) removeStored(userId, old.file);
}

export async function deleteDocument(userId: number, id: string): Promise<void> {
  const list = await listDocuments(userId);
  const doc = list.find((d) => d.id === id);
  if (!doc) return;
  writeIndex(userId, list.filter((d) => d.id !== id));
  if (doc.file) removeStored(userId, doc.file);
}

function removeStored(userId: number, name: string) {
  try {
    const file = new File(folder(userId), name);
    if (file.exists) file.delete();
  } catch {
    // The document is already off the list; a leftover file is harmless.
  }
}
