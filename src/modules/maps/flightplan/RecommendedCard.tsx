// "FlightElevate recommended" on the Plan tab: on request, compares the FAA preferred routes for
// the airport pair, direct and the pilot's own route at every legal cruise altitude in the
// forecast winds, and offers ATC preferred / fastest / least fuel for the pilot to review and use.
// The maths is recommend.ts; this loads the data, works through the candidates a few at a time
// (so the app stays responsive) and shows the options. Planning reference only.
import { memo, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { loadAirportIndex } from '../aviation/airportSearch';
import { timeText, trueCourse } from '../aviation/navMath';
import { withApproachPoints, withParsedRoute, type FlightPlanState, type Waypoint } from './flightPlan';
import { loadNavData } from './navData';
import { COLORS, cardStyle, SectionTitle } from './PlannerBits';
import { loadProcedures } from './procedures';
import { loadPrefRoutes } from './prefRoutes';
import { flyProfile, performanceOf } from './profile';
import {
  aircraftClass,
  cruiseLevels,
  defaultCeiling,
  efficientFloor,
  planningPerf,
  evaluateCandidate,
  pickOptions,
  prefRouteFit,
  TYPE_NAME,
  type Candidate,
  type CandidateResult,
  type LevelResult,
  type Option,
} from './recommend';
import { parseRouteSafe } from './routeParser';
import { useRouteWinds } from './routeWinds';

type Props = { plan: FlightPlanState; onChange: (next: FlightPlanState) => void };
type State =
  | { phase: 'idle' }
  | { phase: 'working'; note: string }
  | { phase: 'done'; key: string; options: Option[]; notes: string[]; considered: number; withWind: boolean }
  | { phase: 'error'; note: string };

const MAX_PREF = 8;
const altText = (ft: number) => (ft >= 18000 ? `FL${Math.round(ft / 100)}` : `${ft.toLocaleString('en-US')} ft`);
const signed = (v: number, unit: string, digits = 0) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(digits)}${unit}`;
const yieldToUi = () => new Promise((r) => setTimeout(r, 0));

/** Key of what the options were worked out for: stale when the airports, runways or aircraft change (not after "Use this"). */
const planKey = (p: FlightPlanState) => [p.waypoints[0]?.ident, p.waypoints.at(-1)?.ident, p.departureRunway, p.arrivalRunway, JSON.stringify(p.aircraft)].join('|');
const middleOf = (route: string) => route.split(/\s+/).filter(Boolean).slice(1, -1).join(' ');

export default memo(function RecommendedCard({ plan, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const first = plan.waypoints[0];
  const last = plan.waypoints.length > 1 ? plan.waypoints[plan.waypoints.length - 1] : null;
  const [state, setState] = useState<State>({ phase: 'idle' });
  const [wantWinds, setWantWinds] = useState(false);
  const winds = useRouteWinds(wantWinds);
  const run = useRef(0);
  const windsRef = useRef(winds);
  windsRef.current = winds;

  // Work it out once the winds are in (or failed): started by the button.
  useEffect(() => {
    if (state.phase !== 'working' || !wantWinds) return;
    if (!winds.ready && !winds.error) return;
    const id = ++run.current;
    void work(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantWinds, winds.ready, winds.error]);

  if (!first || first.type !== 'airport' || !last || last.type !== 'airport') return null;
  const stale = state.phase === 'done' && state.key !== planKey(plan);

  async function work(id: number) {
    const live = () => id === run.current;
    try {
      const dep = first as Waypoint;
      const arr = last as Waypoint;
      setState({ phase: 'working', note: 'Loading preferred routes and procedures…' });
      const [nav, airports, prefs, depProcs, arrProcs] = await Promise.all([
        loadNavData().catch(() => null),
        loadAirportIndex().catch(() => null),
        loadPrefRoutes(dep.ident, arr.ident).catch(() => []),
        loadProcedures(dep.ident).catch(() => null),
        loadProcedures(arr.ident).catch(() => null),
      ]);
      if (!live()) return;
      const base = performanceOf(plan.aircraft);
      const cls = aircraftClass(base);
      const { perf, filled } = planningPerf(base, plan.aircraft, cls, plan.cruiseAltFt ?? null);
      const ceiling = Math.max(defaultCeiling(cls), plan.cruiseAltFt ?? 0);
      const procs = { dep: depProcs, arr: arrProcs, depRunway: plan.departureRunway ?? null, arrRunway: plan.arrivalRunway ?? null };
      const parse = (middle: string): Waypoint[] | null => {
        const text = [dep.ident, middle, arr.ident].filter(Boolean).join(' ');
        const r = parseRouteSafe(text, { nav, airports, procs });
        if (r.tokens.some((t) => t.status === 'notfound' || t.status === 'airway-error' || t.status === 'soon')) return null;
        return withApproachPoints(r.waypoints, plan.approach && plan.approach.airport === arr.ident ? plan.approach : null);
      };

      const notes: string[] = [];
      const candidates: Candidate[] = [];
      candidates.push({ key: 'direct', kind: 'direct', text: '', points: withApproachPoints([dep, arr], plan.approach && plan.approach.airport === arr.ident ? plan.approach : null) });
      const middle = middleOf(plan.route);
      if (middle) candidates.push({ key: 'yours', kind: 'yours', text: middle, points: plan.waypoints });
      let unusable = 0;
      let unread = 0;
      for (const r of prefs) {
        const fit = prefRouteFit(r, cls, ceiling);
        if (!fit.ok) {
          unusable++;
          continue;
        }
        const words = r.route.split(/\s+/).filter(Boolean);
        const text = words.slice(1, -1).join(' ');
        const points = parse(text);
        if (!points) {
          unread++;
          continue;
        }
        candidates.push({ key: `pref${candidates.length}`, kind: 'pref', text, points, pref: r, minFt: fit.min, maxFt: fit.max });
        if (candidates.filter((c) => c.kind === 'pref').length >= MAX_PREF) break;
      }
      if (!prefs.length) notes.push(`No FAA preferred route from ${dep.ident} to ${arr.ident} (or the route file isn't available yet).`);
      if (unusable) notes.push(`${unusable} preferred route${unusable > 1 ? 's' : ''} not for this aircraft (type or altitude).`);
      if (unread) notes.push(`${unread} preferred route${unread > 1 ? 's' : ''} could not be read with the navigation data on this device.`);

      const w = windsRef.current;
      const windAt = w.ready ? w.windAt : null;
      if (!windAt) notes.push('No forecast winds: compared in still air.');
      const mag = trueCourse(dep.lon, dep.lat, arr.lon, arr.lat) - (dep.magvar ?? 0);
      const floor = Math.max(dep.elevation ?? 0, arr.elevation ?? 0) + 1500;
      // Jets / fast props: their efficient altitudes, unless the route is too short to get there.
      const typeFloor = efficientFloor(cls, Boolean(perf.table));
      let levels = cruiseLevels(mag, Math.max(floor, typeFloor), ceiling);
      const totalNm = candidates[0].points.length > 1 ? Math.hypot(arr.lon - dep.lon, arr.lat - dep.lat) * 60 : 0;
      if (!levels.length || (typeFloor && totalNm < typeFloor / 1000 * 6)) levels = cruiseLevels(mag, floor, ceiling);
      else if (typeFloor) notes.push(`Altitudes from ${altText(typeFloor)} up, where a ${cls === 'jet' ? 'jet' : 'turboprop'} is efficient: add a cruise-by-altitude table under Profile to compare every level on its own speed and fuel.`);
      if (filled.length) notes.push(`Typical ${filled.join(', ')} used: set your aircraft's figures under Profile.`);
      const ctx = { perf, windAt, depElevFt: dep.elevation ?? 0, arrElevFt: arr.elevation ?? 0, levels };

      const results: CandidateResult[] = [];
      for (let i = 0; i < candidates.length; i++) {
        if (!live()) return;
        setState({ phase: 'working', note: `Comparing ${i + 1} of ${candidates.length} routes at ${levels.length} altitudes…` });
        await yieldToUi();
        results.push(evaluateCandidate(candidates[i], ctx));
      }
      let yours: LevelResult | null = null;
      if (plan.cruiseAltFt) {
        const r = flyProfile({ points: plan.waypoints, cruiseAltFt: plan.cruiseAltFt, depElevFt: ctx.depElevFt, arrElevFt: ctx.arrElevFt, perf, windAt });
        if (r) yours = { altFt: plan.cruiseAltFt, minutes: r.totals.minutes, fuel: r.totals.fuel, dist: r.totals.dist, windComp: r.phases.cruise.windComp };
      }
      if (!live()) return;
      const options = pickOptions(results, yours);
      setState({ phase: 'done', key: planKey(plan), options, notes, considered: candidates.length, withWind: Boolean(windAt) });
    } catch (e) {
      if (live()) setState({ phase: 'error', note: `Could not work out suggestions (${e instanceof Error ? e.message : 'error'}).` });
    }
  }

  const start = () => {
    setState({ phase: 'working', note: 'Loading winds aloft…' });
    if (wantWinds && (winds.ready || winds.error)) void work(++run.current);
    else setWantWinds(true);
  };

  const use = async (o: Option) => {
    const dep = first.ident;
    const arr = last.ident;
    const route = [dep, o.candidate.text, arr].filter(Boolean).join(' ');
    const [nav, airports, depProcs, arrProcs] = await Promise.all([loadNavData().catch(() => null), loadAirportIndex().catch(() => null), loadProcedures(dep).catch(() => null), loadProcedures(arr).catch(() => null)]);
    const parsed = parseRouteSafe(route, { nav, airports, procs: { dep: depProcs, arr: arrProcs, depRunway: plan.departureRunway ?? null, arrRunway: plan.arrivalRunway ?? null } });
    onChange(withParsedRoute({ ...plan, cruiseAltFt: o.level.altFt }, route, parsed.waypoints));
  };

  return (
    <View>
      {/* Folded by default: suggestions are secondary to the route the pilot sets. */}
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }} hitSlop={6}>
        <SectionTitle>{`FlightElevate recommended ${open ? '▾' : '▸'}`}</SectionTitle>
      </Pressable>
      {open ? (
      <View style={cardStyle}>
        {state.phase === 'idle' || state.phase === 'error' || stale ? (
          <View style={s.intro}>
            <Text style={s.text}>
              Compare the FAA preferred routes (what ATC usually clears), direct and your route at every cruise altitude for your direction of flight, in the forecast winds.
            </Text>
            {state.phase === 'error' ? <Text style={s.warn}>{state.note}</Text> : null}
            {stale ? <Text style={s.muted}>The plan changed since the last suggestions.</Text> : null}
            <Pressable onPress={start} style={({ pressed }) => [s.button, pressed && s.pressed]} accessibilityRole="button">
              <Text style={s.buttonText}>{stale ? 'Suggest again' : 'Suggest route and altitude'}</Text>
            </Pressable>
          </View>
        ) : null}
        {state.phase === 'working' ? (
          <View style={s.working}>
            <ActivityIndicator size="small" />
            <Text style={s.muted}>{state.note}</Text>
          </View>
        ) : null}
        {state.phase === 'done' && !stale ? (
          <View>
            {state.options.length ? (
              state.options.map((o) => <OptionRow key={o.id} o={o} onUse={() => void use(o)} current={o.candidate.text === middleOf(plan.route) && o.level.altFt === plan.cruiseAltFt} />)
            ) : (
              <Text style={[s.text, s.pad]}>No option could be worked out for this aircraft and route.</Text>
            )}
            {state.notes.map((n) => (
              <Text key={n} style={s.note}>
                {n}
              </Text>
            ))}
            <Pressable onPress={start} style={s.again} accessibilityRole="button">
              <Text style={s.link}>Work out again</Text>
            </Pressable>
          </View>
        ) : null}
        <Text style={s.foot}>
          Suggestions to review, not a clearance: ATC assigns the route and altitude. Altitudes for the direction of flight (91.179); terrain, MEAs, airspace, weather and NOTAMs are not checked here.
        </Text>
      </View>
      ) : null}
    </View>
  );
});

function OptionRow({ o, onUse, current }: { o: Option; onUse: () => void; current: boolean }) {
  const c = o.candidate;
  const tags = [o.title, ...o.also.map((a) => (a === 'fastest' ? 'Fastest' : a === 'fuel' ? 'Least fuel' : 'Shortest'))].join(' · ');
  const routeName = c.kind === 'direct' ? 'Direct' : c.kind === 'yours' ? 'Your route' : `FAA preferred, ${TYPE_NAME[c.pref?.type ?? ''] ?? c.pref?.type ?? ''}`;
  const facts = [
    altText(o.level.altFt),
    timeText(o.level.minutes),
    o.level.fuel != null ? `${o.level.fuel.toFixed(0)} gal` : null,
    `${Math.round(o.level.dist)} nm`,
    o.level.windComp != null && Math.abs(o.level.windComp) >= 1 ? `${Math.round(Math.abs(o.level.windComp))} kt ${o.level.windComp > 0 ? 'tail' : 'head'}` : null,
  ].filter(Boolean);
  const vs = o.vsYours ? [signed(o.vsYours.minutes, ' min'), o.vsYours.fuel != null ? signed(o.vsYours.fuel, ' gal') : null].filter(Boolean).join(' · ') : null;
  const p = c.pref;
  const fine = p ? [p.aircraft, p.direction ? `${p.direction.toLowerCase()}` : '', p.area, p.hours ? `hours ${p.hours}` : '', p.alt ? `altitude ${p.alt}` : ''].filter(Boolean).join(' · ') : '';
  return (
    <View style={s.option}>
      <View style={s.optionHead}>
        <Text style={s.tag}>{tags}</Text>
        {current ? (
          <Text style={s.muted}>In use</Text>
        ) : (
          <Pressable onPress={onUse} style={({ pressed }) => [s.use, pressed && s.pressed]} accessibilityRole="button" accessibilityLabel={`Use ${tags}: ${routeName} at ${altText(o.level.altFt)}`}>
            <Text style={s.useText}>Use this</Text>
          </Pressable>
        )}
      </View>
      <Text style={s.facts}>{facts.join(' · ')}</Text>
      {vs ? <Text style={s.muted}>vs your plan: {vs}</Text> : null}
      <Text style={s.routeName}>{routeName}</Text>
      {c.text ? (
        <Text style={s.route} numberOfLines={3}>
          {c.text}
        </Text>
      ) : null}
      {fine ? <Text style={s.fine}>{fine}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  intro: { padding: 12, gap: 8 },
  pad: { padding: 12 },
  text: { fontSize: 13, color: COLORS.ink, lineHeight: 18 },
  muted: { fontSize: 12, color: COLORS.muted },
  warn: { fontSize: 12, color: COLORS.amber },
  button: { alignSelf: 'flex-start', backgroundColor: COLORS.route, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 9 },
  buttonText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  pressed: { opacity: 0.6 },
  working: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12 },
  option: { paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: COLORS.line, gap: 2 },
  optionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  tag: { flex: 1, fontSize: 13, fontWeight: '800', color: COLORS.route },
  use: { borderRadius: 8, borderWidth: 1, borderColor: COLORS.route, paddingHorizontal: 10, paddingVertical: 5 },
  useText: { fontSize: 13, fontWeight: '700', color: COLORS.route },
  facts: { fontSize: 15, fontWeight: '700', color: COLORS.ink, fontVariant: ['tabular-nums'] },
  routeName: { fontSize: 12, fontWeight: '600', color: COLORS.muted, marginTop: 2 },
  route: { fontSize: 12, color: COLORS.ink, fontFamily: 'Menlo' },
  fine: { fontSize: 11, color: COLORS.muted },
  note: { fontSize: 12, color: COLORS.muted, paddingHorizontal: 12, paddingTop: 6 },
  again: { paddingHorizontal: 12, paddingTop: 8 },
  link: { fontSize: 13, fontWeight: '600', color: '#1976d2' },
  foot: { fontSize: 11, color: COLORS.faint, padding: 12 },
});
