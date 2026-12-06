import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { courseText, distanceNm, nmText, timeText } from '../aviation/navMath';
import { loadAirportIndex, searchAirports, type IndexedAirport } from '../aviation/airportSearch';
import ExportPanel from './ExportPanel';
import {
  computePlanSafe,
  insertWaypoint,
  moveWaypoint,
  newFlight,
  parsePlan,
  removeWaypoint,
  reverseRoute,
  routeBounds,
  waypointFromAirport,
  withParsedRoute,
  withWaypoints,
  type FlightPlanState,
  type SavedFlight,
  type Waypoint,
} from './flightPlan';
import AircraftPicker from './AircraftPicker';
import { serverAircraftIds } from './aircraft';
import FuelPanel from './FuelPanel';
import LegsPage from './LegsPage';
import { fuelInputsOf, fuelSummary } from './fuel';
import ProcedurePicker from './ProcedurePicker';
import RecommendedCard from './RecommendedCard';
import { badLegsFrom, setBadLegs } from './hints';
import { loadNavData, preloadNavData } from './navData';
import { Button, cardStyle, COLORS, Empty, NumInput, Note, Row, SectionTitle, Segmented, TRow, zulu } from './PlannerBits';
import LimitMark from './LimitMark';
import ProcedureBriefing from './ProcedureBriefing';
import SpeedBriefing from './SpeedBriefing';
import { AltitudesSection, ProfileSection } from './ProfilePanels';
import { flyProfile, performanceOf } from './profile';
import { parseRouteSafe, type NavData, type RouteToken } from './routeParser';
import { useRouteWinds } from './routeWinds';
import { deleteServerPlan, getServerPlan, listServerPlans, mergeFlights, saveServerPlan, type FlightListItem, type ServerPlanSummary } from './server';
import { loadSavedFlights, storeSavedFlights } from './store';

type Tab = 'plan' | 'navlog' | 'profile' | 'altitudes' | 'fuel' | 'export';
const TABS: [Tab, string][] = [
  ['plan', 'Plan'],
  ['navlog', 'Nav log'],
  ['profile', 'Profile'],
  ['altitudes', 'Altitudes'],
  ['fuel', 'Fuel & weights'],
  ['export', 'Export'],
];

type Props = {
  route: FlightPlanState;
  onChange: (next: FlightPlanState) => void;
  onClose: () => void;
  /** [lon, lat] to rank equal matches by distance (map centre or GPS). */
  near?: [number, number];
  /** Called with [west, south, east, north] when the map should zoom to the route. */
  onFocus?: (bbox: [number, number, number, number]) => void;
};

const typeLabel = (w: Waypoint): string => {
  if (w.type === 'navaid') return w.kind || 'Navaid';
  if (w.type === 'fix') return 'Fix';
  if (w.type === 'airport') return 'Airport';
  return 'Point';
};

/**
 * Flight planner panel, like the website's Flight screen: type a route (KIND KMQJ V24 KCMH) or add,
 * remove and reorder waypoints; aircraft and altitude inputs; nav log; profile (climb / cruise /
 * descent in the forecast winds); altitudes; fuel & weights; export. The plan lives in `route`
 * (see useFlightPlan); every edit goes out through onChange. Planning reference only.
 */
export default function RoutePlanner({ route: plan, onChange, onClose, near, onFocus }: Props) {
  const [tab, setTab] = useState<Tab>('plan');
  const [index, setIndex] = useState<IndexedAirport[] | null>(null);
  const [navWinds, setNavWinds] = useState(true);
  const planRef = useRef(plan);
  planRef.current = plan;
  const wps = plan.waypoints;

  // Load the airport and nav indexes in the background once the panel has opened, so the
  // first route parses at once and the opening animation stays smooth.
  useEffect(() => {
    let live = true;
    // After the panel has opened (idle time), so the opening stays smooth.
    const idle = typeof requestIdleCallback === 'function' ? requestIdleCallback : (fn: () => void) => setTimeout(fn, 50) as unknown as number;
    const cancelIdle = typeof cancelIdleCallback === 'function' ? cancelIdleCallback : (id: number) => clearTimeout(id);
    const task = idle(() => {
      loadAirportIndex().then(
        (list) => live && setIndex(list),
        () => {},
      );
      preloadNavData();
    });
    return () => {
      live = false;
      cancelIdle(task);
    };
  }, []);

  const change = useCallback((patch: Partial<FlightPlanState>) => onChange({ ...planRef.current, ...patch }), [onChange]);
  const focus = useCallback(
    (list: readonly Waypoint[]) => {
      const b = list.length > 1 ? routeBounds(list) : null;
      if (b) onFocus?.(b);
    },
    [onFocus],
  );

  // Winds aloft load once a cruise altitude is set (or Altitudes is opened) and are kept after.
  const winds = useRouteWinds(wps.length > 1 && (plan.cruiseAltFt != null || tab === 'altitudes'));
  const perf = useMemo(() => performanceOf(plan.aircraft), [plan.aircraft]);
  const elev = useMemo(() => ({ dep: wps[0]?.elevation ?? 0, arr: wps.at(-1)?.elevation ?? 0 }), [wps]);
  const result = useMemo(() => computePlanSafe(plan, { windAt: navWinds && plan.cruiseAltFt ? winds.windAt : null }), [plan, navWinds, winds.windAt]);
  const profile = useMemo(() => {
    if (!plan.cruiseAltFt || wps.length < 2) return null;
    try {
      const r = flyProfile({ points: wps, cruiseAltFt: plan.cruiseAltFt, depElevFt: elev.dep, arrElevFt: elev.arr, perf, windAt: winds.windAt });
      return r && { ...r, withWind: Boolean(winds.windAt) };
    } catch (e) {
      console.error('[map] profile failed', e);
      return null;
    }
  }, [plan.cruiseAltFt, wps, elev, perf, winds.windAt]);

  const subtitle =
    wps.length > 1
      ? `${wps[0].ident} → ${wps[wps.length - 1].ident} · ${nmText(result.totals.dist)} · ${timeText((profile ? profile.totals.minutes : result.totals.minutes) ?? NaN)}`
      : 'Add a departure and a destination';

  const panelProps = { plan, waypoints: wps, perf, profile, winds, onChange: change };
  // Nav log style follows the operation (Fuel & weights) until the pilot picks one.
  const operation = fuelInputsOf(plan.fuel).operation;
  const [navStyleChoice, setNavStyleChoice] = useState<'legs' | 'training' | null>(null);
  const navStyle = navStyleChoice ?? (operation === 'school' ? 'training' : 'legs');
  const legsMc = useMemo(() => result.legs.map((l) => l.mc), [result.legs]);
  // Planned fuel at landing, kept with a saved plan: the next flight's FOB suggestion.
  const landingGal = useMemo(() => (profile && plan.fuel?.fobGal ? (fuelSummary(profile, fuelInputsOf(plan.fuel), perf.cruiseGph).landing ?? null) : null), [profile, plan.fuel, perf.cruiseGph]);

  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.title}>Flight plan</Text>
          <Text style={styles.sub} numberOfLines={1}>
            {subtitle}
          </Text>
        </View>
        <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close flight plan">
          <Text style={styles.close}>Done</Text>
        </Pressable>
      </View>
      <View style={styles.headActions}>
        {/* Route actions at the top where they are easy to reach. New flight asks first. */}
        <Pressable onPress={() => onChange(reverseRoute(planRef.current))} disabled={wps.length < 2} hitSlop={8} style={({ pressed }) => [styles.headBtn, pressed && { opacity: 0.6 }, wps.length < 2 && { opacity: 0.35 }]} accessibilityRole="button" accessibilityLabel="Reverse the route">
          <Text style={styles.headBtnText}>⇄ Reverse</Text>
        </Pressable>
        <Pressable onPress={() => focus(wps)} disabled={wps.length < 2} hitSlop={8} style={({ pressed }) => [styles.headBtn, pressed && { opacity: 0.6 }, wps.length < 2 && { opacity: 0.35 }]} accessibilityRole="button" accessibilityLabel="Zoom the map to the route">
          <Text style={styles.headBtnText}>Zoom</Text>
        </Pressable>
        <Pressable
          onPress={() =>
            Alert.alert('Start a new flight?', 'Clears the route, FOB and load. The aircraft and its numbers stay. Save this flight first to keep it.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'New flight', style: 'destructive', onPress: () => onChange(newFlight(planRef.current)) },
            ])
          }
          disabled={wps.length === 0 && !plan.route}
          hitSlop={8}
          style={({ pressed }) => [styles.newBtn, pressed && { opacity: 0.6 }, wps.length === 0 && !plan.route && { opacity: 0.35 }]}
          accessibilityRole="button"
          accessibilityLabel="New flight"
        >
          <Text style={styles.newText}>New flight</Text>
        </Pressable>
      </View>
      {/* All tabs always in view: they wrap onto a second line when the panel is narrow. */}
      <View style={[styles.tabsScroll, styles.tabs]} accessibilityRole="tablist">
        {TABS.map(([id, label]) => (
          <Pressable key={id} onPress={() => setTab(id)} style={[styles.pill, tab === id && styles.pillOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === id }}>
            <Text style={[styles.pillText, tab === id && styles.pillTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </View>

      <ScrollView style={styles.flex} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {tab === 'plan' && <PlanTab plan={plan} change={change} onChange={onChange} index={index} near={near} focus={focus} landingGal={landingGal} />}
        {tab === 'navlog' && (
          <>
            {/* Part 91 / 135: the briefing LEGS page, as the FMS shows it. Flight school: the training nav log. */}
            <View style={styles.navStyle}>
              <Segmented<'legs' | 'training'>
                value={navStyle}
                options={[
                  ['legs', 'Briefing (FMS legs)'],
                  ['training', 'Training nav log'],
                ]}
                onChange={setNavStyleChoice}
              />
            </View>
            {navStyle === 'legs' ? (
              <LegsPage plan={plan} legsMc={legsMc} profile={profile} perf={perf} change={change} />
            ) : (
              <NavLogTab plan={plan} result={result} profile={profile} winds={winds} navWinds={navWinds} setNavWinds={setNavWinds} change={change} />
            )}
          </>
        )}
        {tab === 'profile' && <ProfileSection {...panelProps} />}
        {tab === 'altitudes' && <AltitudesSection {...panelProps} elev={elev} />}
        {tab === 'fuel' && <FuelPanel {...panelProps} />}
        {tab === 'export' && <ExportPanel plan={plan} result={result} profile={profile} perf={perf} />}
        <Text style={styles.disclaimer}>Planning reference only. Not for navigation. True course.</Text>
      </ScrollView>
    </View>
  );
}

/* ---------- Plan tab ---------- */

function PlanTab({
  plan,
  change,
  onChange,
  index,
  near,
  focus,
  landingGal,
}: {
  plan: FlightPlanState;
  change: (patch: Partial<FlightPlanState>) => void;
  onChange: (next: FlightPlanState) => void;
  index: IndexedAirport[] | null;
  near?: [number, number];
  focus: (list: readonly Waypoint[]) => void;
  landingGal: number | null;
}) {
  const wps = plan.waypoints;
  const ac = plan.aircraft;
  const [draft, setDraft] = useState(plan.route);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [parsed, setParsed] = useState<{ text: string; tokens: RouteToken[] } | null>(null);
  // Follow edits made elsewhere (map taps, reorder, another flight) but not while typing.
  useEffect(() => {
    if (!editing) setDraft(plan.route);
  }, [plan.route, editing]);

  const applyRoute = async (raw: string) => {
    const text = raw.toUpperCase().split(/[\s,]+/).filter(Boolean).join(' ');
    setBusy(true);
    try {
      const [nav, airports] = await Promise.all([loadNavData().catch(() => null), index ? Promise.resolve(index) : loadAirportIndex().catch(() => null)]);
      const current = plan;
      const result = parseRouteSafe(text, { nav, airports, near, user: current.waypoints.filter((w) => w.type === 'user') });
      setParsed({ text, tokens: result.tokens });
      setBadLegs(text, badLegsFrom(result.tokens));
      change(withParsedRoute(current, text, result.waypoints));
      focus(result.waypoints);
    } finally {
      setBusy(false);
      setEditing(false);
    }
  };

  // Points added here go before the destination: the destination is changed only under From / To.
  const addPoint = (wp: Waypoint) => {
    const next = wps.length >= 2 ? insertWaypoint(plan, wps.length - 1, wp) : withWaypoints(plan, [...wps, wp]);
    onChange(next);
    focus(next.waypoints);
  };

  const tokens = parsed && parsed.text === plan.route ? parsed.tokens : [];
  const altDist = (a: Waypoint) => (wps.length ? distanceNm(wps[wps.length - 1].lon, wps[wps.length - 1].lat, a.lon, a.lat) : null);

  // From / To, as on the website: the first and last points of the route. Changing one drops the
  // SID (or STAR and approach) that belonged to the old airport, and its runway.
  const first = wps[0];
  const last = wps.length > 1 ? wps[wps.length - 1] : null;
  const setFrom = (a: Waypoint) => {
    const rest = wps.slice();
    if (rest[0]?.type === 'airport') {
      rest.shift();
      while (rest.length && rest[0].proc && rest[0].proc !== '@APP') rest.shift();
    }
    const next = withWaypoints({ ...plan, departureRunway: null }, [a, ...rest]);
    onChange(next);
    focus(next.waypoints);
  };
  const setTo = (a: Waypoint) => {
    const rest = wps.slice();
    if (rest.length > 1 && rest[rest.length - 1].type === 'airport') {
      rest.pop();
      while (rest.length > 1 && rest[rest.length - 1].proc) rest.pop();
    }
    const next = withWaypoints({ ...plan, arrivalRunway: null, approach: null }, [...rest, a]);
    onChange(next);
    focus(next.waypoints);
  };

  return (
    <View>
      <SectionTitle>From / To</SectionTitle>
      <View style={[cardStyle, styles.ends]}>
        <View style={styles.end}>
          <Text style={styles.endLabel}>From</Text>
          {first ? (
            <Text style={styles.endValue} numberOfLines={1}>
              {first.ident} <Text style={styles.endName}>{first.name}</Text>
            </Text>
          ) : null}
          <SearchBox index={index} near={near} airportsOnly placeholder={first ? 'Change departure' : 'Departure airport'} onPick={setFrom} />
        </View>
        <View style={styles.end}>
          <Text style={styles.endLabel}>To</Text>
          {last ? (
            <Text style={styles.endValue} numberOfLines={1}>
              {last.ident} <Text style={styles.endName}>{last.name}</Text>
            </Text>
          ) : null}
          {first ? (
            <SearchBox index={index} near={near} airportsOnly placeholder={last ? 'Change destination' : 'Destination airport'} onPick={setTo} />
          ) : (
            <Text style={styles.hintInline}>Set From first</Text>
          )}
        </View>
      </View>

      <SectionTitle>Route</SectionTitle>
      <View style={cardStyle}>
        <TextInput
          value={draft}
          onChangeText={(t) => {
            setEditing(true);
            setDraft(t.toUpperCase());
          }}
          onFocus={() => setEditing(true)}
          onSubmitEditing={() => applyRoute(draft)}
          placeholder="KIND KMQJ V24 KCMH"
          placeholderTextColor="#b3bac4"
          autoCapitalize="characters"
          autoCorrect={false}
          spellCheck={false}
          returnKeyType="done"
          style={styles.routeInput}
          accessibilityLabel="Route: airports, navaids, fixes and airways"
        />
        <View style={styles.routeActions}>
          <Text style={styles.hintInline}>Airports, navaids, fixes, airways (V24, J45), SIDs / STARs, DCT</Text>
          <View style={styles.flex} />
          {busy ? <ActivityIndicator /> : null}
          <Button label="Set route" tone="primary" onPress={() => applyRoute(draft)} disabled={busy || (draft === plan.route && tokens.length > 0)} />
        </View>
        {tokens.length > 0 ? (
          <View style={styles.chips}>
            {tokens.map((t, i) => (
              <View key={`${t.text}-${i}`} style={[styles.chip, (t.status === 'notfound' || t.status === 'airway-error') && styles.chipBad, (t.status === 'soon' || t.status === 'warn') && styles.chipSoon]}>
                <Text style={[styles.chipText, t.status !== 'ok' && { color: t.status === 'soon' || t.status === 'warn' ? '#92400e' : '#b42318' }]}>{t.text}</Text>
              </View>
            ))}
          </View>
        ) : null}
        {tokens
          .filter((t) => t.note && t.status !== 'ok')
          .map((t, i) => (
            <Text key={i} style={[styles.tokenNote, { color: t.status === 'soon' || t.status === 'warn' ? COLORS.amber : COLORS.red }]}>
              <Text style={{ fontWeight: '700' }}>{t.text}</Text>: {t.note}
            </Text>
          ))}
      </View>

      <ProcedurePicker plan={plan} onChange={onChange} />

      {/* The points between departure and destination. From and To are set only above. */}
      <SectionTitle>{`Points in between (${Math.max(0, wps.length - 2)})`}</SectionTitle>
      <View style={cardStyle}>
        {wps.length < 2 ? <Text style={styles.emptyRow}>Set From and To above, then type a route, pick a SID / STAR, add points below, or tap the map.</Text> : null}
        {wps.length >= 2 && wps.length === 2 ? <Text style={styles.emptyRow}>Direct. Add points below or type a route above.</Text> : null}
        {wps.slice(1, -1).map((w, k) => {
          const i = k + 1;
          return (
            <View key={`${i}-${w.ident}`} style={[styles.wpRow, k === 0 && { borderTopWidth: 0 }]}>
              <Text style={styles.wpIndex}>{i}</Text>
              <View style={styles.flex}>
                <Text style={styles.wpIdent}>{w.ident || '·'}</Text>
                <Text style={styles.wpSub} numberOfLines={1}>
                  {[w.proc ? (w.proc === '@APP' ? 'Approach' : w.name) : typeLabel(w), w.limit || null, w.proc ? null : w.name || `${Math.abs(w.lat).toFixed(3)}${w.lat >= 0 ? 'N' : 'S'} ${Math.abs(w.lon).toFixed(3)}${w.lon >= 0 ? 'E' : 'W'}`].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <IconButton label="▲" a11y={`Move ${w.ident} up`} disabled={i <= 1} onPress={() => onChange(moveWaypoint(plan, i, -1))} />
              <IconButton label="▼" a11y={`Move ${w.ident} down`} disabled={i >= wps.length - 2} onPress={() => onChange(moveWaypoint(plan, i, 1))} />
              <IconButton label="✕" a11y={`Remove ${w.ident}`} onPress={() => onChange(removeWaypoint(plan, i))} />
            </View>
          );
        })}
        <View style={styles.addBox}>
          {wps.length >= 2 ? <SearchBox index={index} near={near} placeholder="Add a navaid, fix or airport before the destination" onPick={addPoint} /> : null}
        </View>
      </View>

      <RecommendedCard plan={plan} onChange={onChange} />

      <SectionTitle>Aircraft and altitude</SectionTitle>
      <View style={cardStyle}>
        <AircraftPicker plan={plan} change={change} />
        <Row label="Speed">
          <NumInput label="Cruise speed in knots" value={ac.tas} onChange={(v) => change({ aircraft: { ...ac, tas: v || 110 } })} unit="kt TAS" />
        </Row>
        <Row label="Fuel burn">
          <NumInput label="Cruise fuel burn in gallons per hour" value={ac.fuelBurnGph} onChange={(v) => change({ aircraft: { ...ac, fuelBurnGph: v } })} unit="gph" />
        </Row>
        <Row label="Cruise alt">
          <NumInput label="Cruise altitude in feet" value={plan.cruiseAltFt} onChange={(v) => change({ cruiseAltFt: v || null })} unit="ft MSL" decimals={false} width={84} />
        </Row>
      </View>
      <Note>Climb, descent and per-phase fuel flow are under Profile. Winds aloft load once a cruise altitude is set.</Note>

      <SectionTitle>Alternates</SectionTitle>
      <View style={cardStyle}>
        {plan.alternates.map((a, i) => (
          <View key={a.ident} style={[styles.wpRow, i === 0 && { borderTopWidth: 0 }]}>
            <View style={styles.flex}>
              <Text style={styles.wpIdent}>{a.ident}</Text>
              <Text style={styles.wpSub} numberOfLines={1}>
                {a.name}
                {altDist(a) !== null ? ` · ${Math.round(altDist(a) as number)} nm from destination` : ''}
              </Text>
            </View>
            <IconButton label="✕" a11y={`Remove alternate ${a.ident}`} onPress={() => change({ alternates: plan.alternates.filter((x) => x.ident !== a.ident) })} />
          </View>
        ))}
        {plan.alternates.length < 3 ? (
          <View style={styles.addBox}>
            <SearchBox
              index={index}
              near={wps.length ? [wps[wps.length - 1].lon, wps[wps.length - 1].lat] : near}
              airportsOnly
              placeholder="Add alternate airport"
              onPick={(a) => !plan.alternates.some((x) => x.ident === a.ident) && change({ alternates: [...plan.alternates, a] })}
            />
          </View>
        ) : null}
      </View>

      <SavedFlights plan={plan} landingGal={landingGal} onOpen={(p) => (onChange(p), focus(p.waypoints))} />
    </View>
  );
}

function IconButton({ label, a11y, onPress, disabled }: { label: string; a11y: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} hitSlop={6} style={[styles.icon, disabled && { opacity: 0.25 }]} accessibilityRole="button" accessibilityLabel={a11y}>
      <Text style={styles.iconText}>{label}</Text>
    </Pressable>
  );
}

/* ---------- Search a point to add ---------- */

type Hit = { key: string; wp: Waypoint };

function SearchBox({ index, near, airportsOnly, placeholder, onPick }: { index: IndexedAirport[] | null; near?: [number, number]; airportsOnly?: boolean; placeholder: string; onPick: (wp: Waypoint) => void }) {
  const [q, setQ] = useState('');
  const [nav, setNav] = useState<NavData | null>(null);
  const text = q.trim();
  // Navaids and fixes load (about 10 MB) the first time something is typed.
  useEffect(() => {
    if (airportsOnly || text.length < 2 || nav) return;
    loadNavData().then(setNav, () => {});
  }, [airportsOnly, text.length, nav]);
  const hits = useMemo<Hit[]>(() => {
    if (!text) return [];
    const out: Hit[] = (index ? searchAirports(index, text, { limit: 6, near: near ?? null }) : []).map((a) => ({ key: `a-${a.ident}-${a.lon}-${a.lat}`, wp: waypointFromAirport(a) }));
    if (!airportsOnly && nav) {
      const list = [...(nav.byIdent.get(text.toUpperCase()) ?? [])];
      if (near) list.sort((a, b) => distanceNm(near[0], near[1], a.lon, a.lat) - distanceNm(near[0], near[1], b.lon, b.lat));
      list.slice(0, 4).forEach((w) => out.push({ key: `n-${w.type}-${w.ident}-${w.lon}-${w.lat}`, wp: w }));
    }
    return out;
  }, [text, index, nav, near, airportsOnly]);
  return (
    <View>
      <TextInput
        value={q}
        onChangeText={setQ}
        placeholder={placeholder}
        placeholderTextColor="#8a93a0"
        autoCapitalize="characters"
        autoCorrect={false}
        clearButtonMode="while-editing"
        style={styles.searchInput}
        accessibilityLabel={placeholder}
      />
      {hits.length > 0 ? (
        <View>
          {hits.map((item) => (
            <Pressable
              key={item.key}
              onPress={() => {
                onPick(item.wp);
                setQ('');
              }}
              style={({ pressed }) => [styles.hit, pressed && { backgroundColor: COLORS.box }]}
              accessibilityRole="button"
            >
              <Text style={styles.hitCode}>{item.wp.ident}</Text>
              <Text style={styles.hitName} numberOfLines={1}>
                {[typeLabel(item.wp), item.wp.name].filter(Boolean).join(' · ')}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : text && (index || nav) ? (
        <Text style={styles.hintInline}>No match for “{text}”.</Text>
      ) : null}
    </View>
  );
}

/* ---------- Nav log tab ---------- */

function NavLogTab({
  plan,
  result,
  profile,
  winds,
  navWinds,
  setNavWinds,
  change,
}: {
  plan: FlightPlanState;
  result: ReturnType<typeof computePlanSafe>;
  profile: ReturnType<typeof flyProfile> | null;
  winds: ReturnType<typeof useRouteWinds>;
  navWinds: boolean;
  setNavWinds: (v: boolean) => void;
  change: (patch: Partial<FlightPlanState>) => void;
}) {
  if (result.legs.length === 0) return <Empty>Add a departure and a destination to see the nav log.</Empty>;
  const hasFuel = (plan.aircraft.fuelBurnGph ?? 0) > 0;
  const usingWind = navWinds && plan.cruiseAltFt != null && winds.windAt != null;
  const hasLimits = plan.waypoints.some((w) => w.lim);
  const perfOf = useMemo(() => performanceOf(plan.aircraft), [plan.aircraft]);
  const flex = hasLimits ? [2.3, 0.85, 0.9, 0.8, 1.1, 0.85, 1.1] : [2.3, 0.9, 1, 0.9, 1.2, 0.9];
  const stat = (label: string, value: string) => (
    <View style={styles.stat} key={label}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
  const t = result.totals;
  return (
    <View>
      <View style={styles.stats}>
        {stat('Distance', nmText(t.dist))}
        {stat('ETE', t.minutes != null ? timeText(t.minutes) : '–')}
        {stat('Fuel', t.fuel != null ? `${t.fuel.toFixed(1)} gal` : '–')}
        {stat('Speed', `${plan.aircraft.tas} kt`)}
      </View>
      <Row label="Winds">
        <Segmented<'on' | 'off'>
          value={navWinds ? 'on' : 'off'}
          options={[
            ['on', 'Forecast'],
            ['off', 'None'],
          ]}
          onChange={(v) => setNavWinds(v === 'on')}
        />
        <Text style={styles.hintInline}>
          {!navWinds
            ? 'Still air at the TAS.'
            : plan.cruiseAltFt == null
              ? 'Set a cruise altitude (Plan) to use winds aloft.'
              : usingWind && winds.frame
                ? `GFS for ${zulu(winds.frame.time)} at ${plan.cruiseAltFt.toLocaleString('en-US')} ft`
                : winds.error || 'Loading winds aloft…'}
        </Text>
        {winds.error ? <Button label="Retry" onPress={winds.retry} /> : null}
      </Row>
      <TRow header flex={flex} cells={['Leg', 'TC', 'NM', 'GS', 'ETE', 'Fuel', ...(hasLimits ? ['Limit'] : [])]} />
      {result.legs.map((l, i) => (
        <TRow
          key={i}
          flex={flex}
          highlight={l.state === 'active'}
          color={l.state === 'past' ? COLORS.faint : l.state === 'active' ? '#86168a' : undefined}
          onPress={() => change({ activeLeg: i })}
          cells={[
            <View key="leg">
              <Text style={[styles.legName, l.state === 'active' && { color: '#86168a' }, l.state === 'past' && { color: COLORS.faint }]}>
                {l.from || '·'} → {l.to || '·'}
              </Text>
              {l.wind ? (
                <Text style={styles.legWind}>
                  Wind {String(Math.round(l.wind.dir)).padStart(3, '0')}°/{Math.round(l.wind.speed)}
                  {l.th != null ? ` · TH ${String(Math.round(l.th) % 360).padStart(3, '0')}°` : ''}
                </Text>
              ) : null}
              {profile?.pointAlt[i + 1] != null && i + 1 < result.legs.length ? (
                <Text style={styles.legWind}>Plan {Math.round(profile.pointAlt[i + 1]).toLocaleString('en-US')} ft at {l.to}</Text>
              ) : null}
            </View>,
            courseText(l.tc),
            l.dist.toFixed(1),
            l.gs != null ? String(Math.round(l.gs)) : '–',
            l.minutes != null ? timeText(l.minutes) : '–',
            hasFuel && l.fuel != null ? l.fuel.toFixed(1) : '–',
            ...(hasLimits
              ? [
                  <View key="lim" style={{ alignItems: 'flex-end' }}>
                    <LimitMark lim={plan.waypoints[i + 1]?.lim} size={11} />
                  </View>,
                ]
              : []),
          ]}
        />
      ))}
      <TRow bold flex={flex} cells={['Total', '', t.dist.toFixed(t.dist >= 1000 ? 0 : 1), '', t.minutes != null ? timeText(t.minutes) : '–', t.fuel != null ? t.fuel.toFixed(1) : '–', ...(hasLimits ? [''] : [])]} />
      <ProcedureBriefing waypoints={plan.waypoints} profile={profile} />
      <SpeedBriefing waypoints={plan.waypoints} profile={profile} perf={perfOf} />
      {result.legs.length > 1 ? (
        <Note>
          Active leg {result.legs[result.activeLeg].from || '·'} → {result.legs[result.activeLeg].to || '·'} · {nmText(result.remaining.dist)} to go
          {result.remaining.minutes != null ? ` · ${timeText(result.remaining.minutes)}` : ''}. Tap a leg to make it the active one.
        </Note>
      ) : null}
      {profile ? (
        <Note>
          With climb, cruise at {plan.cruiseAltFt?.toLocaleString('en-US')} ft and descent: {timeText(profile.totals.minutes)}
          {profile.totals.fuel != null ? `, ${profile.totals.fuel.toFixed(1)} gal` : ''}
          {profile.withWind ? ' in the forecast winds' : ''}. See Profile.
        </Note>
      ) : null}
      <Note>
        GS, ETE and fuel are leg by leg at the cruise altitude with no climb or descent{usingWind ? ', in the forecast wind at each leg' : ''}. TC is true course; TH is true heading with the wind correction.
      </Note>
    </View>
  );
}

/* ---------- Saved flights ---------- */

function SavedFlights({ plan, landingGal, onOpen }: { plan: FlightPlanState; landingGal: number | null; onOpen: (p: FlightPlanState) => void }) {
  const [flights, setFlights] = useState<SavedFlight[]>([]);
  const flightsRef = useRef<SavedFlight[]>([]);
  const [remote, setRemote] = useState<ServerPlanSummary[]>([]);
  const [show, setShow] = useState(false);
  const [note, setNote] = useState('');
  const asked = useRef(false);
  const planRef = useRef(plan);
  planRef.current = plan;
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    loadSavedFlights().then((l) => live.current && (flightsRef.current = l) && setFlights(l));
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    if (!show || asked.current) return;
    asked.current = true;
    listServerPlans().then(
      (l) => live.current && setRemote(l),
      () => {},
    );
  }, [show]);
  const items = useMemo(() => mergeFlights(flights, remote), [flights, remote]);

  const store = (list: SavedFlight[]) => {
    flightsRef.current = list;
    setFlights(list);
    storeSavedFlights(list);
  };
  const flash = (text: string) => {
    setNote(text);
    setTimeout(() => live.current && setNote(''), 2500);
  };
  const save = () => {
    const p = planRef.current;
    const name = p.waypoints.length > 1 ? `${p.waypoints[0].ident} → ${p.waypoints[p.waypoints.length - 1].ident}` : p.name || 'Flight';
    const id = p.id || `f${Date.now()}`;
    const fuel = { ...(p.fuel || {}) };
    if (landingGal != null) fuel.landingGal = Math.round(landingGal * 10) / 10;
    else delete fuel.landingGal;
    const saved: FlightPlanState = { ...p, id, name, fuel };
    store([{ id, name, savedAt: new Date().toISOString(), plan: saved }, ...flightsRef.current.filter((f) => f.id !== id)].slice(0, 30));
    onOpen(saved);
    setNote('Saving…');
    saveServerPlan(saved, serverAircraftIds(saved)).then(
      (rec) => {
        if (!rec?.id) throw new Error('no id');
        // Remember the server's id so the next save adds a revision instead of a new plan.
        store(flightsRef.current.map((f) => (f.id === id ? { ...f, plan: { ...f.plan, serverId: rec.id } } : f)));
        if (planRef.current.id === id) onOpen({ ...planRef.current, serverId: rec.id });
        if (live.current) setRemote((l) => [rec, ...l.filter((r) => r.id !== rec.id)]);
        flash('Saved');
      },
      () => flash('Saved on this device only'),
    );
  };
  const open = (f: FlightListItem) => {
    setShow(false);
    if (!f.remote && f.plan) return onOpen(f.plan);
    if (f.serverId == null) return;
    getServerPlan(f.serverId).then(
      (rec) => {
        const p = { ...parsePlan(rec?.plan), serverId: rec.id };
        onOpen({ ...p, id: p.id || `s${rec.id}` });
      },
      () => flash('Could not open that flight'),
    );
  };
  const remove = (f: FlightListItem) => {
    store(flightsRef.current.filter((x) => x.id !== f.id));
    const serverId = f.serverId;
    if (serverId != null) {
      setRemote((l) => l.filter((r) => String(r.id) !== String(serverId)));
      deleteServerPlan(serverId).catch(() => {});
    }
  };

  return (
    <View>
      <SectionTitle>Saved flights</SectionTitle>
      <View style={styles.buttons}>
        <Button label={note || 'Save this flight'} onPress={save} disabled={plan.waypoints.length < 2} />
        <Button label={`Saved (${items.length}) ${show ? '▴' : '▾'}`} onPress={() => setShow((s) => !s)} />
      </View>
      {show ? (
        <View style={cardStyle}>
          {items.length === 0 ? <Text style={styles.emptyRow}>No saved flights yet.</Text> : null}
          {items.map((f, i) => (
            <View key={f.id} style={[styles.wpRow, i === 0 && { borderTopWidth: 0 }]}>
              <Pressable style={styles.flex} onPress={() => open(f)} accessibilityRole="button">
                <Text style={styles.wpIdent}>{f.name}</Text>
                <Text style={styles.wpSub} numberOfLines={1}>
                  {f.remote ? 'Saved on another device' : f.plan?.route || 'Direct'}
                  {f.savedAt ? ` · ${new Date(f.savedAt).toLocaleDateString()}` : ''}
                </Text>
              </Pressable>
              <IconButton label="✕" a11y={`Delete ${f.name}`} onPress={() => remove(f)} />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  panel: {
    width: 420,
    maxWidth: '100%',
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  headerText: { flex: 1 },
  title: { fontSize: 22, fontWeight: '800', color: COLORS.ink },
  sub: { fontSize: 13, color: COLORS.route, fontWeight: '600', marginTop: 1 },
  close: { fontSize: 16, fontWeight: '600', color: COLORS.blue },
  navStyle: { marginHorizontal: 12, marginTop: 10, alignSelf: 'flex-start' },
  headActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: COLORS.rule },
  headBtn: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: COLORS.rule, backgroundColor: '#fff' },
  headBtnText: { fontSize: 15, fontWeight: '600', color: COLORS.ink },
  newBtn: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, borderColor: '#f0a99f', backgroundColor: '#fdf1ef' },
  newText: { fontSize: 15, fontWeight: '600', color: COLORS.red },
  tabsScroll: { flexGrow: 0, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: COLORS.rule },
  ends: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 8, padding: 12 },
  end: { flexGrow: 1, flexBasis: 160, minWidth: 0, gap: 4 },
  endLabel: { fontSize: 11, fontWeight: '700', color: COLORS.muted, textTransform: 'uppercase' },
  endValue: { fontSize: 17, fontWeight: '800', color: COLORS.ink },
  endName: { fontSize: 12, fontWeight: '400', color: COLORS.muted },
  swap: { alignSelf: 'center', width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.box },
  swapText: { fontSize: 18, fontWeight: '700', color: COLORS.ink },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 12, paddingVertical: 8, gap: 6 },
  pill: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, backgroundColor: '#f1f5f9' },
  pillOn: { backgroundColor: COLORS.ink },
  pillText: { fontSize: 14, fontWeight: '600', color: '#334155' },
  pillTextOn: { color: '#fff' },
  body: { paddingBottom: 24, backgroundColor: '#f6f8fa', flexGrow: 1 },
  disclaimer: { fontSize: 11, color: '#94a3b8', paddingHorizontal: 16, paddingTop: 12 },
  routeInput: { fontSize: 17, color: COLORS.ink, paddingHorizontal: 12, paddingTop: 12, paddingBottom: 8, letterSpacing: 0.5 },
  routeActions: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingBottom: 10 },
  hintInline: { fontSize: 12, color: COLORS.muted, flexShrink: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 12, paddingBottom: 10 },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 14, backgroundColor: '#334155' },
  chipBad: { backgroundColor: '#fdecea', borderWidth: 1, borderColor: '#f1a9a0' },
  chipSoon: { backgroundColor: '#fff4e0', borderWidth: 1, borderColor: '#f0c27a' },
  chipText: { fontSize: 13, fontWeight: '700', color: '#fff' },
  tokenNote: { fontSize: 12, paddingHorizontal: 12, paddingBottom: 8 },
  emptyRow: { fontSize: 14, color: COLORS.muted, padding: 14 },
  wpRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.line },
  wpIndex: { width: 34, fontSize: 11, fontWeight: '700', color: COLORS.route },
  wpIdent: { fontSize: 16, fontWeight: '700', color: COLORS.ink },
  wpSub: { fontSize: 12, color: COLORS.muted },
  icon: { width: 32, height: 32, borderRadius: 8, backgroundColor: COLORS.box, alignItems: 'center', justifyContent: 'center' },
  iconText: { fontSize: 13, color: COLORS.ink },
  addBox: { padding: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.line, gap: 6 },
  addAt: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 12, paddingTop: 10 },
  searchInput: { fontSize: 15, color: COLORS.ink, backgroundColor: COLORS.box, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 9 },
  hit: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, paddingHorizontal: 4 },
  hitCode: { width: 60, fontSize: 15, fontWeight: '700', color: COLORS.sky },
  hitName: { flex: 1, fontSize: 14, color: COLORS.ink },
  stats: { flexDirection: 'row', backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 10, gap: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: COLORS.rule },
  stat: { flex: 1 },
  statLabel: { fontSize: 11, fontWeight: '700', color: COLORS.muted, textTransform: 'uppercase' },
  statValue: { fontSize: 16, fontWeight: '700', color: COLORS.ink, marginTop: 1 },
  legName: { fontSize: 14, fontWeight: '600', color: COLORS.ink },
  legWind: { fontSize: 11, color: COLORS.muted },
});
