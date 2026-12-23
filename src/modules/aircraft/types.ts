export const CATEGORIES = ['Airplane', 'Rotorcraft', 'Glider', 'Lighter-than-Air', 'Powered Lift', 'Simulator'] as const;
export const CLASSES = ['ASEL', 'AMEL', 'ASES', 'AMES', 'Helicopter', 'Gyroplane', 'Glider', 'Airship', 'Balloon', 'Powered Lift', 'FFS', 'FTD', 'ATD'] as const;

/** Which classes belong to each category (FAA). */
export const CLASSES_BY_CATEGORY: Record<string, readonly string[]> = {
  Airplane: ['ASEL', 'AMEL', 'ASES', 'AMES'],
  Rotorcraft: ['Helicopter', 'Gyroplane'],
  Glider: ['Glider'],
  'Lighter-than-Air': ['Airship', 'Balloon'],
  'Powered Lift': ['Powered Lift'],
  Simulator: ['FFS', 'FTD', 'ATD'],
};

const CLASS_NAMES: Record<string, string> = {
  ASEL: 'Single Engine Land',
  AMEL: 'Multi Engine Land',
  ASES: 'Single Engine Sea',
  AMES: 'Multi Engine Sea',
  FFS: 'Full Flight Simulator',
  FTD: 'Flight Training Device',
  ATD: 'Aviation Training Device',
};

/** Dropdown groups for the class field, limited to the chosen category. */
export function classOptions(category: string) {
  return [
    {
      title: category,
      options: (CLASSES_BY_CATEGORY[category] ?? CLASSES).map((c) => ({ value: c, label: c, detail: CLASS_NAMES[c] })),
    },
  ];
}

export const CATEGORY_OPTIONS = [{ title: 'Category', options: CATEGORIES.map((c) => ({ value: c, label: c })) }];

/** The class to keep when the category changes: the same one if it still fits, else the first. */
export function classFor(category: string, current: string): string {
  const list = CLASSES_BY_CATEGORY[category] ?? CLASSES;
  return list.includes(current) ? current : list[0];
}

/** The pilot's own profile (/pilot-aircraft). No meters or maintenance. */
export type PilotAircraft = {
  id: number;
  source: 'personal';
  registration: string;
  make: string | null;
  model: string | null;
  aircraft_category: string;
  aircraft_class: string;
  is_complex: boolean;
  is_high_performance: boolean;
  is_tailwheel: boolean;
  is_turbine: boolean;
  engine_count: number;
  cruise_speed_kts: number | null;
  fuel_burn_gph: number | null;
  fuel_capacity_gal: number | null;
  /** Flight planner performance: climb / descent and the POH cruise table. */
  performance?: PilotPerformance | null;
  /** A published weight and balance profile (set up on the website, My aircraft). */
  has_weight_balance?: boolean;
  notes: string | null;
};

export type PilotPerformance = {
  climb_tas?: number | null;
  climb_fpm?: number | null;
  climb_gph?: number | null;
  descent_tas?: number | null;
  descent_fpm?: number | null;
  descent_gph?: number | null;
  cruise_table?: { alt_ft: number; tas: number; gph?: number | null }[];
};

export type PilotAircraftInput = Omit<PilotAircraft, 'id' | 'source' | 'has_weight_balance'>;

/** A school (operator) aircraft, read-only in the app. Available while the pilot is in that school. */
export type SchoolAircraft = {
  id: number;
  /** The make, e.g. Cessna. */
  name: string;
  model: string | null;
  category: string | null;
  aircraft_class: string | null;
  registration: string | null;
  status?: string;
  image?: string | null;
  /** Meters come from the server as decimals in text ("1234.5"). */
  current_hobbs?: string | number | null;
  current_tach?: string | number | null;
  current_tach_2?: string | number | null;
  has_engine_2?: boolean;
  total_hours?: string | number | null;
  total_cycles?: number | null;
  engine_1_cycles?: number | null;
  engine_2_cycles?: number | null;
  additional_attributes?: Record<string, unknown> | null;
  default_location_id?: number | null;
  calendar_location_ids?: number[] | null;
  organization?: { id: number; name: string } | null;
};

export type Squawk = { id: number; description: string | null; status: string | null };

/** One aircraft from GET /aircraft/{id}: the list's fields plus its squawks. */
export type SchoolAircraftDetail = SchoolAircraft & { squawks?: Squawk[] };

/** What the app may change on a school aircraft (PUT /aircraft/{id}); only changed fields are sent. */
export type SchoolAircraftChanges = Partial<
  Pick<SchoolAircraft, 'name' | 'model' | 'category' | 'aircraft_class' | 'status' | 'has_engine_2' | 'total_cycles' | 'engine_1_cycles' | 'engine_2_cycles'>
> & {
  serial_number?: string;
  current_hobbs?: number;
  current_tach?: number;
  current_tach_2?: number;
  total_hours?: number;
  additional_attributes?: Record<string, unknown> | null;
  default_location_id?: number | null;
  calendar_location_ids?: number[];
  /** A picture by web address (the website's "Enter image URL"). */
  image?: string;
};

export type SchoolLocation = { id: number; name: string };

/** The website's rule (aircraftPermissions.js): admins, or a role with "edit aircraft". The server checks it again. */
export function canEditSchoolAircraft(user: { roles?: string[]; permissions?: string[] } | null | undefined): boolean {
  const roles = (user?.roles ?? []).map((r) => r.toLowerCase().replace(/[\s_-]+/g, ' '));
  return roles.includes('admin') || roles.includes('super admin') || !!user?.permissions?.includes('edit aircraft');
}

/** Two engines, by the website's rule: marked so, or a multi-engine class. */
export function isMultiEngine(a: { has_engine_2?: boolean; aircraft_class?: string | null } | null | undefined): boolean {
  const cls = (a?.aircraft_class ?? '').trim().toUpperCase();
  return !!a?.has_engine_2 || cls === 'AMEL' || cls === 'AMES' || cls.includes('MULTI');
}

/** Status as the website words it. */
export function statusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'in_service':
      return 'In service';
    case 'maintenance':
      return 'Maintenance';
    case 'not_in_service':
      return 'Not in service';
    case 'retired':
      return 'Retired';
    default:
      return status ?? '';
  }
}

/** "1234.5 hrs", or a dash when the school hasn't entered it. */
export function meter(v: string | number | null | undefined, digits = 1): string {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return n == null || !Number.isFinite(n) ? '--' : `${n.toFixed(digits)} hrs`;
}
