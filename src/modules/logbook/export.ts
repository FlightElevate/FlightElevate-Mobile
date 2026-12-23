import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

import { cachedEntries, hours } from './api';
import { confirmedOnly } from './drafts';
import type { LogbookEntry } from './types';

/**
 * Export the pilot's logbook from the backup on the phone, so it works offline too.
 * The file opens in the phone's share sheet: save to Files, AirDrop, email, print.
 * Unconfirmed imported drafts are left out, like the totals: they aren't part of the logbook yet.
 */
/** title: full column name. short: PDF header. part: which PDF part (1, 2, or both). */
type Col = {
  title: string;
  short: string;
  part: 1 | 2 | 'both';
  value: (e: LogbookEntry) => string | number;
  total?: 'hours' | 'count';
};

const f = (e: LogbookEntry, key: string) => (e as unknown as Record<string, unknown>)[key];
const hrs = (key: string) => (e: LogbookEntry) => hours(f(e, key) as number | string | null).toFixed(1);
const cnt = (key: string) => (e: LogbookEntry) => Number(f(e, key) ?? 0) || 0;

/** The PDF's columns. The CSV has its own list (toCsv), kept the same as the website's. */
const COLUMNS: Col[] = [
  { title: 'Date', short: 'Date', part: 'both', value: (e) => e.flight_date },
  { title: 'Aircraft model', short: 'Model', part: 1, value: (e) => e.aircraft_model ?? '' },
  { title: 'Aircraft Make', short: 'Make', part: 1, value: (e) => e.aircraft_make ?? '' },
  { title: 'Aircraft Ident', short: 'Ident', part: 'both', value: (e) => e.aircraft_registration ?? '' },
  { title: 'Category', short: 'Cat', part: 1, value: (e) => e.aircraft_category ?? '' },
  { title: 'Class', short: 'Class', part: 1, value: (e) => e.aircraft_class ?? '' },
  { title: 'From', short: 'From', part: 1, value: (e) => e.route_from ?? '' },
  { title: 'To', short: 'To', part: 1, value: (e) => e.route_to ?? '' },
  { title: 'Via', short: 'Via', part: 1, value: (e) => String(f(e, 'route_via') ?? '') },
  { title: 'Total Flight Time', short: 'Total', part: 1, value: hrs('total_hours'), total: 'hours' },
  { title: 'Airplane Single Engine Land', short: 'SEL', part: 1, value: hrs('asel_hours'), total: 'hours' },
  { title: 'Airplane Single Engine Sea', short: 'SES', part: 1, value: hrs('ases_hours'), total: 'hours' },
  { title: 'Airplane Multi Engine Land', short: 'MEL', part: 1, value: hrs('amel_hours'), total: 'hours' },
  { title: 'Rotorcraft Helicopter', short: 'Helo', part: 1, value: hrs('helicopter_hours'), total: 'hours' },
  { title: 'Turbine', short: 'Turbine', part: 1, value: hrs('turbine_hours'), total: 'hours' },
  { title: 'Airplane Multi Engine Sea', short: 'MES', part: 1, value: hrs('ames_hours'), total: 'hours' },
  { title: 'Tailwheel', short: 'Tailwheel', part: 1, value: hrs('tailwheel_hours'), total: 'hours' },
  { title: 'Glider', short: 'Glider', part: 1, value: hrs('glider_hours'), total: 'hours' },
  { title: 'Night', short: 'Night', part: 2, value: hrs('night_hours'), total: 'hours' },
  { title: 'Actual Instrument', short: 'Actual inst', part: 2, value: hrs('actual_instrument_hours'), total: 'hours' },
  { title: 'Simulated Instrument', short: 'Sim inst (hood)', part: 2, value: hrs('simulated_instrument_hours'), total: 'hours' },
  { title: 'Flight Simulator', short: 'Flight sim', part: 2, value: hrs('flight_simulator_hours'), total: 'hours' },
  { title: 'Cross Country', short: 'XC', part: 2, value: hrs('cross_country_hours'), total: 'hours' },
  { title: 'Solo', short: 'Solo', part: 2, value: hrs('solo_hours'), total: 'hours' },
  { title: 'Pilot in Command', short: 'PIC', part: 2, value: hrs('pic_hours'), total: 'hours' },
  { title: 'Second in Command', short: 'SIC', part: 2, value: hrs('sic_hours'), total: 'hours' },
  { title: 'Dual Received', short: 'Dual rcvd', part: 2, value: hrs('dual_hours'), total: 'hours' },
  { title: 'Dual Given', short: 'Dual given', part: 2, value: hrs('dual_given_hours'), total: 'hours' },
  { title: 'No. of Approaches', short: 'Appr', part: 2, value: cnt('approach_count'), total: 'count' },
  {
    title: 'Approach Types',
    short: 'Appr types',
    part: 2,
    value: (e) => {
      const t = f(e, 'approach_type');
      return Array.isArray(t) ? t.join(' ') : String(t ?? '');
    },
  },
  { title: 'Takeoffs (Day)', short: 'TO day', part: 2, value: cnt('takeoffs_day'), total: 'count' },
  { title: 'Takeoffs (Night)', short: 'TO night', part: 2, value: cnt('takeoffs_night'), total: 'count' },
  { title: 'Landings (Day)', short: 'Ldg day', part: 2, value: cnt('landings_day'), total: 'count' },
  { title: 'Landings (Night)', short: 'Ldg night', part: 2, value: cnt('landings_night'), total: 'count' },
  { title: 'Remarks', short: 'Remarks', part: 2, value: (e) => e.notes ?? '' },
];

const stamp = () => new Date().toISOString().slice(0, 10);

function sortedEntries(entries: LogbookEntry[]) {
  return [...entries].sort((a, b) => String(a.flight_date).localeCompare(String(b.flight_date)));
}

/** One CSV cell, quoted only when needed (same rule as the website). */
const csvCell = (v: unknown) => {
  const s = v == null ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** The website's CSV file format: UTF-8 BOM (Excel), CRLF line endings. */
export const csvText = (rows: unknown[][]) => '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');

/** The website's CSV columns, in its order (Logbook.jsx buildCsvFromListData). Hours are plain numbers. */
const CSV_HOURS_1: [title: string, key: string][] = [
  ['Total Flight Time', 'total_hours'],
  ['Airplane Single Engine Land', 'asel_hours'],
  ['Airplane Single Engine Sea', 'ases_hours'],
  ['Airplane Multi Engine Land', 'amel_hours'],
  ['Rotorcraft Helicopter', 'helicopter_hours'],
  ['Turbine', 'turbine_hours'],
  ['Airplane Multi Engine Sea', 'ames_hours'],
  ['Tailwheel', 'tailwheel_hours'],
  ['Glider', 'glider_hours'],
  ['Night', 'night_hours'],
  ['Actual Instrument', 'actual_instrument_hours'],
  ['Simulated Instrument', 'simulated_instrument_hours'],
  ['Flight Simulator', 'flight_simulator_hours'],
  ['Cross Country', 'cross_country_hours'],
  ['Solo', 'solo_hours'],
  ['Pilot in Command', 'pic_hours'],
  ['Second in Command', 'sic_hours'],
  ['Dual Received', 'dual_hours'],
  ['Dual Given', 'dual_given_hours'],
];

/** The same file the website exports for a pilot's own logbook, newest flight first. */
export function toCsv(entries: LogbookEntry[]): string {
  const header = [
    'Date', 'Aircraft model', 'Aircraft Make', 'Aircraft Ident', 'From', 'To', 'Via',
    ...CSV_HOURS_1.map(([title]) => title),
    'No. of Approaches', 'Approach Types',
    'Takeoffs (Day)', 'Takeoffs (Night)', 'Landings (Day)', 'Landings (Night)',
    'Remarks',
  ];
  const rows = sortedEntries(entries).reverse().map((e) => {
    const types = f(e, 'approach_type');
    const date = String(e.flight_date ?? '').slice(0, 10);
    return [
      date ? `\t${date}` : '', // the tab keeps Excel from turning the date into its own format
      e.aircraft_model ?? f(e, 'aircraft') ?? '',
      e.aircraft_make ?? '',
      e.aircraft_registration ?? '',
      e.route_from ?? '',
      e.route_to ?? '',
      e.route_via ?? '',
      ...CSV_HOURS_1.map(([, key]) => hours(f(e, key) as number | string | null)),
      f(e, 'approach_count') ?? 0,
      Array.isArray(types) ? types.join(',') : (types ?? ''),
      f(e, 'takeoffs_day') ?? 0,
      f(e, 'takeoffs_night') ?? 0,
      f(e, 'landings_day') ?? 0,
      f(e, 'landings_night') ?? 0,
      String(e.notes ?? f(e, 'summary') ?? '').replace(/\n/g, ' '),
    ];
  });
  return csvText([header, ...rows]);
}

const esc = (v: string | number) =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * PDF logbook styles. Only our own style for now; more (e.g. Jeppesen-like layouts) can be added
 * here as options: each style sets the rows per page and which columns go on the left and right
 * sides. Column titles refer to COLUMNS.
 */
export type LogbookStyleId = 'flightelevate';

type LogbookStyle = {
  /** Internal name; not printed on the PDF. */
  name: string;
  rowsPerPage: number;
  /** Row height in points; tall rows leave room to write on a printout. */
  rowHeight: number;
  left: string[];
  right: string[];
};

export const LOGBOOK_STYLES: Record<LogbookStyleId, LogbookStyle> = {
  flightelevate: {
    name: 'FlightElevate',
    rowsPerPage: 15,
    rowHeight: 24,
    left: COLUMNS.filter((c) => c.part === 1 || c.part === 'both').map((c) => c.title),
    right: COLUMNS.filter((c) => c.part === 2 || c.part === 'both').map((c) => c.title),
  },
};

const columnsFor = (titles: string[]) => titles.map((t) => COLUMNS.find((c) => c.title === t)).filter((c): c is Col => !!c);

function sumCols(entries: LogbookEntry[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of COLUMNS) {
    if (c.total) out[c.title] = entries.reduce((acc, e) => acc + Number(c.value(e) || 0), 0);
  }
  return out;
}

function fmtTotal(c: Col, v: number | undefined): string {
  if (!c.total) return '';
  return c.total === 'count' ? String(Math.round(v ?? 0)) : (v ?? 0).toFixed(1);
}

/** Like a paper logbook, zero hours and counts are left blank on the page (totals still show 0). */
function cell(c: Col, e: LogbookEntry): string | number {
  const v = c.value(e);
  return c.total && Number(v) === 0 ? '' : v;
}

/** One side of a logbook page: numbered rows, then This page / Brought forward / Total to date. */
function pageSide(
  rowsPerPage: number,
  rows: LogbookEntry[],
  firstRowNo: number,
  cols: Col[],
  sums: { page: Record<string, number>; forward: Record<string, number>; toDate: Record<string, number> },
): string {
  const head = `<th class="no">#</th>` + cols.map((c) => `<th>${esc(c.short)}</th>`).join('');
  const filled = rows
    .map(
      (e, i) =>
        `<tr><td class="no">${firstRowNo + i}</td>${cols
          .map((c) => `<td class="${c.title === 'Remarks' ? 'wrap' : ''}">${esc(cell(c, e))}</td>`)
          .join('')}</tr>`,
    )
    .join('');
  // Blank numbered rows fill the page, like a printed logbook.
  const blanks = Array.from({ length: Math.max(0, rowsPerPage - rows.length) }, (_, i) =>
    `<tr><td class="no">${firstRowNo + rows.length + i}</td>${cols.map(() => '<td></td>').join('')}</tr>`,
  ).join('');
  const body = filled + blanks;
  const totalRow = (label: string, vals: Record<string, number>, cls: string) =>
    `<tr class="${cls}"><td class="no"></td>${cols
      .map((c, i) => `<td>${i === 0 ? `<b>${label}</b>` : `<b>${esc(fmtTotal(c, vals[c.title]))}</b>`}</td>`)
      .join('')}</tr>`;
  const foot =
    totalRow('This page', sums.page, 't1') + totalRow('Brought forward', sums.forward, 't2') + totalRow('Total to date', sums.toDate, 't3');
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody><tfoot>${foot}</tfoot></table>`;
}

/**
 * PDF laid out like a paper logbook, in the chosen style. Flights are split into logbook pages
 * (15 rows in the FlightElevate style);
 * each logbook page prints as a pair of landscape sides that belong together:
 *   Page N · Left  = flights & aircraft
 *   Page N · Right = conditions, role & landings (same flights, same row numbers)
 * Each side ends with This page / Brought forward / Total to date.
 */
export function toHtml(entries: LogbookEntry[], pilotName: string, styleId: LogbookStyleId = 'flightelevate'): string {
  const style = LOGBOOK_STYLES[styleId];
  const ROWS_PER_PAGE = style.rowsPerPage;
  const sorted = sortedEntries(entries);
  const left = columnsFor(style.left);
  const right = columnsFor(style.right);
  const pages: LogbookEntry[][] = [];
  for (let i = 0; i < sorted.length; i += ROWS_PER_PAGE) pages.push(sorted.slice(i, i + ROWS_PER_PAGE));
  if (pages.length === 0) pages.push([]);

  let forward: Record<string, number> = sumCols([]);
  const sides: string[] = [];
  pages.forEach((rows, idx) => {
    const page = sumCols(rows);
    const toDate: Record<string, number> = {};
    for (const k of Object.keys(page)) toDate[k] = (forward[k] ?? 0) + page[k];
    const sums = { page, forward, toDate };
    const pageNo = idx + 1;
    const label = (side: string, what: string) =>
      `<div class="top"><div><b>Pilot logbook: ${esc(pilotName)}</b> · ${esc(what)}</div><div class="pg">Page ${pageNo} of ${pages.length} · ${side}</div></div>`;
    const bottom = (side: string) => `<div class="bottom">Page ${pageNo} of ${pages.length} · ${side} · exported ${esc(stamp())} from FlightElevate</div>`;
    const firstRowNo = 1; // rows are numbered per page, matching left and right
    sides.push(
      `<section class="side">${label('Left', 'Flights & aircraft')}${pageSide(ROWS_PER_PAGE, rows, firstRowNo, left, sums)}${bottom('Left')}</section>`,
      `<section class="side">${label('Right', 'Conditions, role & landings')}${pageSide(ROWS_PER_PAGE, rows, firstRowNo, right, sums)}${bottom('Right')}</section>`,
    );
    forward = toDate;
  });

  return `<!DOCTYPE html><html><head><meta charset="utf-8" />
<style>
  body { font-family: -apple-system, Helvetica, Arial, sans-serif; font-size: 7pt; color: #111; margin: 0; }
  .side { page-break-after: always; }
  .side:last-child { page-break-after: auto; }
  .top { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 4px; font-size: 8pt; }
  .pg { font-weight: 700; font-size: 9pt; }
  .bottom { margin-top: 4px; text-align: right; color: #666; font-size: 6.5pt; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 0.5pt solid #bbb; padding: 2px 3px; text-align: left; vertical-align: top; white-space: nowrap; }
  tbody td { height: ${style.rowHeight}pt; }
  td.wrap { white-space: normal; min-width: 170px; width: 22%; } /* Remarks: room to write */
  th { background: #eef2f7; font-size: 6.5pt; white-space: normal; } /* headers may wrap; values stay on one line */
  .no { width: 14px; color: #666; text-align: right; }
  tr { page-break-inside: avoid; }
  tfoot td { background: #f6f6f6; }
  tr.t3 td { background: #e8eef6; }
</style></head><body>
${sides.join('\n')}
</body></html>`;
}

async function share(file: File, mimeType: string, UTI: string, dialogTitle = 'Export logbook') {
  // Never hand over an empty or unfinished file.
  if (!file.exists || file.size === 0) throw new Error('The export file could not be created. Please try again.');
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  await Sharing.shareAsync(file.uri, { mimeType, UTI, dialogTitle });
}

/** A fresh file in the phone's cache with a readable name. */
function freshFile(name: string): File {
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  return file;
}

/** Writes a CSV file completely, then opens the share sheet. `csv` comes from csvText. */
export async function shareCsv(name: string, csv: string, dialogTitle: string): Promise<void> {
  const file = freshFile(name);
  file.create();
  file.writeSync(csv);
  await share(file, 'text/csv', 'public.comma-separated-values-text', dialogTitle);
}

export async function exportCsv(): Promise<void> {
  await shareCsv(`logbook_${stamp()}.csv`, toCsv(confirmedOnly(await cachedEntries())), 'Export logbook');
}

export async function exportPdf(pilotName: string, styleId: LogbookStyleId = 'flightelevate'): Promise<void> {
  const entries = confirmedOnly(await cachedEntries());
  // Landscape US Letter in points: iOS ignores the page size set in the HTML.
  const { uri } = await Print.printToFileAsync({
    html: toHtml(entries, pilotName, styleId),
    width: 792,
    height: 612,
    margins: { left: 24, right: 24, top: 24, bottom: 24 },
  });
  // Give the PDF a proper name (the print tool uses a random one) and check it before sharing.
  const printed = new File(uri);
  const file = freshFile(`FlightElevate-logbook-${stamp()}.pdf`);
  printed.copySync(file);
  await share(file, 'application/pdf', 'com.adobe.pdf');
}
