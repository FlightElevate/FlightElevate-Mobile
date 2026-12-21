/** A logbook entry as the backend lists it (/logbooks). */
export type LogbookEntry = {
  id: number;
  flight_date: string;
  aircraft_registration: string | null;
  aircraft_make: string | null;
  aircraft_model: string | null;
  aircraft_category: string | null;
  aircraft_class: string | null;
  aircraft_source?: 'personal' | 'school' | null;
  route_from?: string | null;
  route_to?: string | null;
  route_via?: string | null;
  total_hours: number | string | null;
  pic_hours?: number | string | null;
  night_hours?: number | string | null;
  status?: string;
  aircraft_id?: number | null;
  pilot_aircraft_id?: number | null;
  dual_hours?: number | string | null;
  cross_country_hours?: number | string | null;
  actual_instrument_hours?: number | string | null;
  landings_day?: number | null;
  landings_night?: number | null;
  notes?: string | null;
  /** True while an offline edit of this entry is waiting to be sent. */
  pending?: boolean;
  /** Imported on the website (CSV or photo) and not confirmed yet: listed, but not counted or exported. */
  is_draft?: boolean;
  /** Where an import came from: csv:foreflight, csv:logten, csv:myflightbook, csv:generic or image. */
  import_source?: string | null;
  import_batch_id?: string | null;
  /** Things the import wants the pilot to check, e.g. a possible duplicate. */
  import_warnings?: ImportWarning[] | null;
  confirmed_at?: string | null;
};

/** One note the importer attached to a draft (backend DraftEntryFactory / DuplicateFinder). */
export type ImportWarning = {
  code?: string;
  field?: string | null;
  message?: string;
  /** possible_duplicate only: */
  level?: 'likely' | 'possible';
  match_id?: number;
  resolved?: boolean | string;
};

/** Hour fields of an entry, grouped like the website logbook form. */
export const HOUR_SECTIONS: { title: string; fields: [key: string, label: string][] }[] = [
  {
    title: 'Aircraft category hours',
    fields: [
      ['asel_hours', 'Single Engine Land'],
      ['ases_hours', 'Single Engine Sea'],
      ['amel_hours', 'Multi Engine Land'],
      ['ames_hours', 'Multi Engine Sea'],
      ['helicopter_hours', 'Helicopter'],
      ['glider_hours', 'Glider'],
      ['turbine_hours', 'Turbine'],
      ['tailwheel_hours', 'Tailwheel'],
    ],
  },
  {
    title: 'Condition hours',
    fields: [
      ['night_hours', 'Night'],
      ['actual_instrument_hours', 'Actual Instrument'],
      ['simulated_instrument_hours', 'Simulated (Hood)'],
      ['flight_simulator_hours', 'Flight Simulator'],
      ['cross_country_hours', 'Cross Country'],
    ],
  },
  {
    title: 'Role hours',
    fields: [
      ['pic_hours', 'Pilot in Command'],
      ['sic_hours', 'Second in Command'],
      ['solo_hours', 'Solo'],
      ['dual_hours', 'Dual Received'],
      ['dual_given_hours', 'Dual Given'],
    ],
  },
];

export const HOUR_KEYS = HOUR_SECTIONS.flatMap((s) => s.fields.map(([k]) => k));

export const COUNT_FIELDS: [key: string, label: string][] = [
  ['takeoffs_day', 'Takeoffs (Day)'],
  ['takeoffs_night', 'Takeoffs (Night)'],
  ['landings_day', 'Landings (Day)'],
  ['landings_night', 'Landings (Night)'],
];

export const APPROACH_TYPES = ['ILS', 'LPV', 'LNAV', 'RNAV', 'VOR', 'LOC', 'NDB', 'Visual'];

/** Class -> its category-hours field (filled with the total when left empty). */
export const CLASS_HOURS_FIELD: Record<string, string> = {
  ASEL: 'asel_hours',
  ASES: 'ases_hours',
  AMEL: 'amel_hours',
  AMES: 'ames_hours',
  Helicopter: 'helicopter_hours',
  Glider: 'glider_hours',
};

/** What the app sends to create or update an entry in the pilot's own logbook. */
export type NewEntry = {
  flight_date: string;
  aircraft_id?: number | null;
  pilot_aircraft_id?: number | null;
  aircraft_registration?: string | null;
  aircraft_make?: string | null;
  aircraft_model?: string | null;
  aircraft_category: string;
  aircraft_class: string;
  simulator_device_type?: string | null;
  route_from?: string | null;
  route_to?: string | null;
  route_via?: string | null;
  total_hours: number;
  approach_type?: string[];
  approach_count?: number;
  notes?: string | null;
  /** Hour and count fields (HOUR_KEYS, COUNT_FIELDS). */
  [field: string]: number | string | string[] | null | undefined;
};

/** A change saved on the phone while offline, waiting to be sent (in order). */
export type QueuedEntry =
  | {
      localId: string;
      kind?: 'create'; // older items have no kind: they are creates
      entry: NewEntry;
      createdAt: string;
      /** Set when the backend refused it (e.g. a validation problem); the pilot fixes or removes it. */
      error?: string | null;
    }
  | {
      localId: string;
      kind: 'update';
      id: number;
      /** Only the fields that changed. */
      changes: Partial<NewEntry>;
      /** For the "waiting to send" list. */
      label: string;
      createdAt: string;
      error?: string | null;
    };
