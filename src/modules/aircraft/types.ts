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
  name: string;
  model: string | null;
  category: string | null;
  aircraft_class: string | null;
  registration: string | null;
  status?: string;
  organization?: { id: number; name: string } | null;
};
