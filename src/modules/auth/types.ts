/** What the backend returns as personal_plan (App\PilotApp\PersonalPlan::summary). */
export type PlanSummary = {
  is_personal: boolean;
  plan: 'logbook' | 'maps' | 'bundle' | null;
  plan_ends_at: string | null;
  free_logbook_hours: number;
  logged_hours: number | null;
  can_add_logbook_entry: boolean;
};

export type User = {
  id: number;
  name: string;
  email?: string;
  organization_id: number | null;
  organization?: { id: number; name: string } | null;
  roles?: string[];
  can_use_map?: boolean;
  personal_plan?: PlanSummary;
};
