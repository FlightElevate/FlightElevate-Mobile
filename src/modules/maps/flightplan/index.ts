// Flight planner for the map: route parser, plan engine, nav log, profile, fuel & weights, winds on
// route, exports, and the UI (RoutePlanner panel, RouteLayers map layers).
//
// Wiring (NativeMap / MapScreen):
//   const [route, setRoute] = useFlightPlan();                       // persisted current plan
//   <RouteLayers route={route} />                                    // inside the map
//   map tap:  setRoute(addWaypointFromMap(route, { ident, lon, lat, name }))
//   panel:    <RoutePlanner route={route} onChange={setRoute} onClose={...} near={center} onFocus={fitBounds} />
export { default as RoutePlanner } from './RoutePlanner';
export { default } from './RoutePlanner';
export { RouteLayers } from './RouteLayers';
export { useFlightPlan, setFlightPlan, getFlightPlan } from './store';
export {
  addWaypointFromMap,
  computePlan,
  computePlanSafe,
  emptyPlan,
  insertWaypoint,
  moveWaypoint,
  newFlight,
  parsePlan,
  removeWaypoint,
  reverseRoute,
  routeBounds,
  serializePlan,
  waypointFromAirport,
  withParsedRoute,
  withWaypoints,
  windTriangle,
  PLAN_STORAGE_KEY,
  PLAN_VERSION,
} from './flightPlan';
export type { FlightPlanState, Waypoint, WaypointType, Leg, PlanResult, MapPoint, SavedFlight, Env } from './flightPlan';
export { parseRoute, parseRouteSafe } from './routeParser';
export type { NavData, ParsedRoute, RouteToken, ParseContext } from './routeParser';
export { loadNavData } from './navData';
export { flyProfile, groundSpeed, performanceOf } from './profile';
export type { AircraftInput, Perf, Profile, Wind, WindAt } from './profile';
export { FUEL_TYPES, OPERATIONS, RESERVE_RULES, fuelInputsOf, fuelLog, fuelSummary, fuelWarnings, limitStatus, taxiFuelGal, weightLadder } from './fuel';
export type { FuelInputsRaw, FuelInputs } from './fuel';
export { buildIcaoFpl, validateIcaoPlan, fplFromPlan, levelText, speedText, dofText } from './icao';
export { toGarminFpl, toGpx, toKml, garminType, foreflightLink, foreflightRoute } from './formats';
export { navlogText } from './navlog';
export { ALT_LEVELS, makeWindAt, useRouteWinds } from './routeWinds';
export { buildRouteGeo, greatCircle } from './routeGeo';
export { listServerPlans, getServerPlan, saveServerPlan, deleteServerPlan, toServerPlan, mergeFlights } from './server';
export { useProcedureSync, useAirportProcedures } from './procSync';
export { loadProcedures, procedureOptions, approachOptions, approachPoints, runwaysOf } from './procedures';
