import { File } from 'expo-file-system';

import { api, ApiError } from '@/modules/core/api';
import type { PlanSummary } from '@/modules/auth/types';

import type { ImportWarning } from './types';

/** Same import as the website (POST /logbooks/import/csv): preview first, then save as drafts. */
export const IMPORT_SOURCES = [
  { value: 'foreflight', label: 'ForeFlight', detail: 'CSV export' },
  { value: 'logten', label: 'LogTen Pro', detail: 'Tab-delimited export' },
  { value: 'myflightbook', label: 'MyFlightbook', detail: 'CSV' },
  { value: 'generic', label: 'Other app or spreadsheet', detail: 'CSV' },
];

export type ImportResult = {
  source?: string;
  rows_found?: number;
  drafts_created?: number;
  total_hours?: number | string | null;
  possible_duplicates?: number;
  preview?: { line: number; fields?: { flight_date?: string | null }; warnings?: ImportWarning[] }[];
  skipped?: { line: number; reason: string }[];
  unmapped_columns?: string[];
  errors?: string[];
  plan?: PlanSummary | null;
};

const EXTENSIONS = ['.csv', '.tsv', '.txt'];
const MAX_BYTES = 10 * 1024 * 1024; // the server's limit

/** The phone's file picker (Files, iCloud Drive, AirDrop saves). Null when the pilot cancels. */
export async function pickLogbookFile(): Promise<File | null> {
  const picked = await File.pickFileAsync({
    mimeTypes: ['text/csv', 'text/comma-separated-values', 'text/tab-separated-values', 'text/plain'],
  });
  if (picked.canceled) return null;
  const file = picked.result;
  if (!EXTENSIONS.includes(file.extension.toLowerCase())) throw new Error('Choose the CSV, TSV or TXT file exported by your logbook app.');
  if (file.size > MAX_BYTES) throw new Error('This file is larger than 10 MB. Split it into smaller files, for example by year.');
  return file;
}

export async function sendLogbookFile(file: File, source: string | null, dryRun: boolean): Promise<ImportResult> {
  const form = new FormData();
  form.append('file', file as unknown as Blob);
  if (source) form.append('source', source);
  if (dryRun) form.append('dry_run', '1');
  // A long logbook takes the server a while to read.
  const { data } = await api<ImportResult>('/logbooks/import/csv', { method: 'POST', body: form, timeoutMs: 90000 });
  return data;
}

/** "No flights found" answers still carry the result, with the reasons. */
export function resultFromError(e: unknown): ImportResult | null {
  const d = e instanceof ApiError ? (e.details as ImportResult | null) : null;
  return d && typeof d === 'object' && 'rows_found' in d ? d : null;
}
