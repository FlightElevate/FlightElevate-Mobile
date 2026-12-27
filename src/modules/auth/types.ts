/** What the backend returns as personal_plan (App\PilotApp\PersonalPlan::summary). */
export type PlanSummary = {
  is_personal: boolean;
  plan: 'logbook' | 'maps' | 'bundle' | null;
  plan_ends_at: string | null;
  free_logbook_hours: number;
  logged_hours: number | null;
  can_add_logbook_entry: boolean;
  /** PILOT_FREE_ACCESS: everyone has Logbook + Maps at no charge for now; checkout is paused. */
  free_access?: boolean;
  free_access_message?: string | null;
  /** Standard free hours (300) and extra free hours Super Admin gave this pilot; free_logbook_hours is both. */
  base_free_hours?: number;
  extra_free_hours?: number;
  /**
   * May pay for a plan now. False while inside the free hours (the backend refuses checkout
   * then), when checkout is switched off (PILOT_CHECKOUT_ENABLED) or during free access.
   * Pay buttons follow this.
   */
  can_buy?: boolean;
  buy_blocked?: 'free_access' | 'checkout_off' | 'covered_by_school' | 'under_free_hours' | null;
  buy_blocked_message?: string | null;
  checkout_enabled?: boolean;
  /**
   * PILOT_CHECKOUT_IN_APP: pay buttons in this app (iOS and Android). Off until App Store /
   * Play Store in-app purchase exists: pilots subscribe on the website and the plan works here.
   */
  checkout_in_app_enabled?: boolean;
  /** PILOT_MAPS_FREE: the map is free for everyone. */
  maps_free?: boolean;
};

export type User = {
  id: number;
  name: string;
  email?: string;
  organization_id: number | null;
  organization?: { id: number; name: string } | null;
  roles?: string[];
  /** Effective permissions at the current school, e.g. 'edit aircraft' (set on the website's Roles screen). */
  permissions?: string[];
  can_use_map?: boolean;
  /** Countries whose map data they see (ISO codes, Primary location's first). See maps/countries.ts. */
  map_countries?: string[];
  personal_plan?: PlanSummary;
};
