import type { DocumentFields } from './types';

/**
 * Document kinds and their expiry rules: the same as the website's school Documents form
 * (DocumentFormModal.jsx). Change both together.
 */
export type DocumentKind = {
  key: string;
  title: string;
  /** manual: type the date. months: a date plus N months. medical: FAA class and exam date. */
  expiry: 'manual' | 'months' | 'medical';
  months?: number;
  /** Runs to the last day of the month. */
  endOfMonth?: boolean;
  dateLabel?: string;
  resultLabel?: string;
  hint?: string;
};

export const DOCUMENT_KINDS: DocumentKind[] = [
  {
    key: 'pilot_certificate',
    title: 'Pilot Certificate (FAA)',
    expiry: 'months',
    months: 24,
    endOfMonth: true,
    dateLabel: 'Last flight review',
    resultLabel: 'Next flight review due',
    hint: "FAA pilot certificates don't expire. Enter your last flight review to see when the next one is due.",
  },
  { key: 'pilot_license_intl', title: 'Pilot License (non-FAA)', expiry: 'manual' },
  { key: 'medical', title: 'Medical Certificate', expiry: 'medical' },
  { key: 'drivers_license', title: "Driver's License", expiry: 'manual' },
  {
    key: 'cfi_certificate',
    title: 'CFI Certificate',
    expiry: 'months',
    months: 24,
    endOfMonth: true,
    dateLabel: 'Recent experience last met',
    resultLabel: 'Recent experience ends',
    hint: 'CFI certificates no longer expire. Enter the date you last met the recent-experience requirements.',
  },
  {
    key: 'tsa_training',
    title: 'TSA Security Training',
    expiry: 'months',
    months: 12,
    endOfMonth: false,
    dateLabel: 'Training certificate date',
    resultLabel: 'Training expires',
  },
  { key: 'ftsp', title: 'FTSP Clearance (Alien)', expiry: 'manual' },
  {
    key: 'citizenship',
    title: 'Proof of U.S. Citizenship',
    expiry: 'manual',
    hint: 'Add an expiry date only if the proof is a passport.',
  },
  {
    key: 'flight_review',
    title: 'Flight Review',
    expiry: 'months',
    months: 24,
    endOfMonth: true,
    dateLabel: 'Flight review date',
    resultLabel: 'Next flight review due',
  },
  { key: 'custom', title: 'Other', expiry: 'manual' },
];

export const MEDICAL_CLASSES = ['Class 1', 'Class 2', 'Class 3'];
const WARNING_DAYS = 30;

export const kindFor = (key: string): DocumentKind =>
  DOCUMENT_KINDS.find((k) => k.key === key) ?? DOCUMENT_KINDS[DOCUMENT_KINDS.length - 1];

const pad = (n: number) => String(n).padStart(2, '0');
export const toIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** A real calendar date written as YYYY-MM-DD, or null. */
export function parseDate(text: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((text ?? '').trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return toIso(d) === m[0] ? d : null; // refuses 2027-02-30
}

const endOfMonthAfter = (d: Date, months: number) => new Date(d.getFullYear(), d.getMonth() + months + 1, 0);

function sameDayAfter(d: Date, months: number): Date {
  const lastDay = endOfMonthAfter(d, months).getDate();
  return new Date(d.getFullYear(), d.getMonth() + months, Math.min(d.getDate(), lastDay));
}

function ageOn(born: Date, on: Date): number {
  const age = on.getFullYear() - born.getFullYear();
  const m = on.getMonth() - born.getMonth();
  return m < 0 || (m === 0 && on.getDate() < born.getDate()) ? age - 1 : age;
}

export type Expiry = { date: string; lines: string[] };

/**
 * FAA medical validity (14 CFR 61.23), by class and age on the exam date. The expiry is the end of
 * the privileges of the class itself; the lower classes it still covers are listed after it.
 * With no date of birth, 40 or over is assumed (the shorter, safer period).
 */
function medicalExpiry(cls: string | null, examText: string | null, bornText: string | null): Expiry | null {
  const exam = parseDate(examText);
  if (!exam || !cls) return null;
  const born = parseDate(bornText);
  const over40 = born ? ageOn(born, exam) >= 40 : true;
  const until = (months: number) => toIso(endOfMonthAfter(exam, months));
  const first = until(over40 ? 6 : 12);
  const second = until(12);
  const third = until(over40 ? 24 : 60);
  const assumed = born ? [] : ['No date of birth: age 40 or over is assumed.'];

  if (cls === 'Class 1') {
    const lines = [`First class until ${first}`];
    if (over40) lines.push(`Second class until ${second}`);
    return { date: first, lines: [...lines, `Third class until ${third}`, ...assumed] };
  }
  if (cls === 'Class 2') return { date: second, lines: [`Second class until ${second}`, `Third class until ${third}`, ...assumed] };
  return { date: third, lines: [`Third class until ${third}`, ...assumed] };
}

/** The expiry worked out from the kind's rule. Null when it is typed by hand or a date is missing. */
export function computedExpiry(f: Pick<DocumentFields, 'kind' | 'medical_class' | 'exam_date' | 'date_of_birth' | 'base_date'>): Expiry | null {
  const kind = kindFor(f.kind);
  if (kind.expiry === 'medical') return medicalExpiry(f.medical_class, f.exam_date, f.date_of_birth);
  if (kind.expiry !== 'months') return null;
  const base = parseDate(f.base_date);
  if (!base) return null;
  const date = toIso((kind.endOfMonth ? endOfMonthAfter : sameDayAfter)(base, kind.months ?? 0));
  return { date, lines: [`${kind.resultLabel}: ${date}`] };
}

export type DocumentStatus = { tone: 'none' | 'valid' | 'soon' | 'expired'; label: string };

export function statusOf(doc: { kind: string; expiry_date: string | null }, today = new Date()): DocumentStatus {
  const expiry = parseDate(doc.expiry_date);
  const review = doc.kind === 'pilot_certificate' || doc.kind === 'flight_review'; // the review falls due; nothing expires
  if (!expiry) return { tone: 'none', label: review ? 'No flight review date' : 'No expiry date' };
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Math.round((expiry.getTime() - start.getTime()) / 86400000);
  const count = `${Math.abs(days)} ${Math.abs(days) === 1 ? 'day' : 'days'}`;
  if (days < 0) return { tone: 'expired', label: review ? `Flight review overdue by ${count}` : `Expired ${count} ago` };
  if (days === 0) return { tone: 'soon', label: review ? 'Flight review due today' : 'Expires today' };
  if (days < WARNING_DAYS) return { tone: 'soon', label: review ? `Flight review due in ${count}` : `Expires in ${count}` };
  return { tone: 'valid', label: `${review ? 'Flight review due' : 'Expires'} ${doc.expiry_date}` };
}
