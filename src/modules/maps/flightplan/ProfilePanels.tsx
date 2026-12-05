// Profile and Altitudes panels (port of the website's flightplan/ProfileSection and AltitudesSection).
// The side view is plain RN Views (no SVG library): a row of bars, one per slice of the flight.
import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { nmText, timeText } from '../aviation/navMath';
import type { FlightPlanState, Waypoint } from './flightPlan';
import { Button, COLORS, Empty, fmtFt, gal, Note, NumInput, Row, SectionTitle, TRow, windColor, windText, zulu } from './PlannerBits';
import { flyProfile, type AircraftInput, type CruiseRow, type Perf, type Profile } from './profile';
import { aircraftClass, typicalJetTable } from './recommend';
import { ALT_LEVELS, type RouteWinds } from './routeWinds';

export type PanelProps = {
  plan: FlightPlanState;
  waypoints: Waypoint[];
  perf: Perf;
  profile: Profile | null;
  winds: RouteWinds;
  onChange: (patch: Partial<FlightPlanState>) => void;
};

const forecastNote = (winds: RouteWinds): string => (winds.frame && winds.meta ? `NOAA GFS forecast for ${zulu(winds.frame.time)} (run ${zulu(winds.meta.run)})` : 'NOAA GFS forecast');

/** Altitude against distance, with top of climb / descent and the waypoints. */
function SideView({ profile, waypoints }: { profile: Profile; waypoints: Waypoint[] }) {
  const total = profile.totals.dist;
  const top = Math.max(profile.cruiseAltFt, profile.topAltFt) * 1.15 || 1000;
  const COLS = 48;
  const bars = useMemo(() => {
    const tr = profile.track;
    const out: number[] = [];
    let i = 1;
    for (let c = 0; c < COLS; c++) {
      const d = ((c + 0.5) / COLS) * total;
      while (i < tr.length - 1 && tr[i].dist < d) i++;
      const a = tr[i - 1];
      const b = tr[i] ?? a;
      const f = b.dist > a.dist ? Math.min(1, Math.max(0, (d - a.dist) / (b.dist - a.dist))) : 1;
      out.push(a.alt + (b.alt - a.alt) * f);
    }
    return out;
  }, [profile, total]);
  const pct = (d: number) => `${Math.min(100, Math.max(0, (d / total) * 100))}%` as `${number}%`;
  const last = profile.pointDist.length - 1;
  let shown = 0;
  return (
    <View style={styles.sideWrap}>
      <Text style={styles.sideAlt}>{profile.cruiseAltFt.toLocaleString('en-US')} ft</Text>
      <View style={styles.side} accessibilityLabel="Side view of the flight">
        {bars.map((alt, i) => (
          <View key={i} style={[styles.bar, { height: `${Math.max(1.5, (alt / top) * 100)}%` }]} />
        ))}
        {profile.reachedCruise && profile.tocDist > 0 ? <View style={[styles.mark, { left: pct(profile.tocDist) }]} /> : null}
        {profile.todDist != null ? <View style={[styles.mark, { left: pct(profile.todDist) }]} /> : null}
      </View>
      <View style={styles.axis}>
        {profile.pointDist.map((d, i) => {
          // Skip a name that would sit on top of the one before (or the destination's).
          const crowded = i !== last && ((i > 0 && ((d - profile.pointDist[shown]) / total) * 100 < 14) || ((profile.pointDist[last] - d) / total) * 100 < 14);
          if (!crowded) shown = i;
          if (crowded) return null;
          const left = i === 0 ? 0 : i === last ? undefined : (d / total) * 100;
          return (
            <Text key={i} style={[styles.axisText, i === last ? { right: 0 } : i === 0 ? { left: 0 } : { left: `${left}%` as `${number}%`, marginLeft: -20, width: 40, textAlign: 'center' }]} numberOfLines={1}>
              {waypoints[i]?.ident || ''}
            </Text>
          );
        })}
      </View>
      <View style={styles.marks}>
        {profile.reachedCruise && profile.tocDist > 0 ? (
          <Text style={styles.markText}>
            TOC {Math.round(profile.tocDist)} nm · {timeText(profile.phases.climb.minutes)}
            {profile.phases.climb.fuel != null ? ` · ${profile.phases.climb.fuel.toFixed(1)} gal` : ''}
          </Text>
        ) : null}
        {profile.todDist != null ? (
          <Text style={styles.markText}>
            TOD {Math.round(profile.todDist)} nm · {timeText(profile.phases.descent.minutes)} to land
            {profile.phases.descent.fuel != null ? ` · ${profile.phases.descent.fuel.toFixed(1)} gal` : ''}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/**
 * Cruise by altitude: TAS and fuel flow at each altitude from the POH / AFM, used by the profile and
 * the Recommended options (blended between rows). Empty = the cruise figures above at every altitude.
 */
function CruiseTable({ ac, perf, cruiseAltFt, onChange }: { ac: AircraftInput; perf: Perf; cruiseAltFt: number | null; onChange: (rows: CruiseRow[] | null) => void }) {
  const rows = ac.cruiseTable ?? [];
  const set = (i: number, patch: Partial<CruiseRow>) => onChange(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const add = () => {
    const top = rows.length ? Math.max(...rows.map((r) => r.altFt || 0)) : (cruiseAltFt ?? 4000) - 2000;
    onChange([...rows, { altFt: top + 2000, tas: perf.tas, gph: perf.cruiseGph }]);
  };
  const jet = aircraftClass(perf) === 'jet';
  const fillJet = () => {
    const ref = cruiseAltFt && cruiseAltFt >= 20000 ? cruiseAltFt : 35000;
    onChange(typicalJetTable(perf.tas, perf.cruiseGph, ref).filter((r) => r.altFt % 4000 === 1000 || r.altFt === 10000 || r.altFt === 41000));
  };
  const flex = [1.3, 1, 1, 0.6];
  return (
    <View>
      <SectionTitle>Cruise by altitude</SectionTitle>
      {rows.length ? (
        <>
          <TRow header flex={flex} cells={['Altitude ft', 'TAS kt', 'Flow gph', '']} />
          {rows.map((r, i) => (
            <TRow
              key={i}
              flex={flex}
              align={['left', 'right', 'right', 'right']}
              cells={[
                <NumInput key="a" label={`Row ${i + 1} altitude`} value={r.altFt || null} onChange={(v) => set(i, { altFt: v ?? 0 })} decimals={false} width={76} />,
                <NumInput key="t" label={`Row ${i + 1} true airspeed`} value={r.tas || null} onChange={(v) => set(i, { tas: v ?? 0 })} width={60} />,
                <NumInput key="g" label={`Row ${i + 1} fuel flow`} value={r.gph} fallback={perf.cruiseGph} onChange={(v) => set(i, { gph: v })} width={60} />,
                <Button key="x" label="✕" tone="danger" onPress={() => onChange(rows.length > 1 ? rows.filter((_, k) => k !== i) : null)} />,
              ]}
            />
          ))}
        </>
      ) : null}
      <View style={styles.tableButtons}>
        <Button label="Add altitude" onPress={add} />
        {jet ? <Button label="Fill typical jet" onPress={fillJet} /> : null}
        {rows.length ? <Button label="Clear" tone="danger" onPress={() => onChange(null)} /> : null}
      </View>
      <Note>
        {rows.length
          ? 'Cruise speed and fuel flow at each altitude (blended between rows); used by the profile and the Recommended options. Leave flow empty to use the cruise flow.'
          : jet
            ? 'Add your AFM cruise figures by altitude, or fill typical jet numbers (the same Mach at every level, about 2 % less fuel per 1,000 ft higher) and adjust them. Without a table, the cruise figures above are used at every altitude.'
            : 'Add your POH cruise figures by altitude so altitudes are compared on their own speed and fuel. Without a table, the cruise figures above are used at every altitude.'}
      </Note>
    </View>
  );
}

const PHASES = [
  ['climb', 'Climb'],
  ['cruise', 'Cruise'],
  ['descent', 'Descent'],
] as const;

export function ProfileSection({ plan, waypoints, perf, profile, winds, onChange }: PanelProps) {
  const ac = plan.aircraft;
  const setAc = (patch: Partial<AircraftInput>) => onChange({ aircraft: { ...ac, ...patch } });
  const totals = profile?.totals;
  return (
    <View>
      <Row label="Cruise alt">
        <NumInput label="Cruise altitude" value={plan.cruiseAltFt} onChange={(v) => onChange({ cruiseAltFt: v || null })} unit="ft MSL" decimals={false} width={84} />
      </Row>
      <SectionTitle>Aircraft (grey = default)</SectionTitle>
      <TRow header flex={[1.1, 1, 1, 1]} cells={['', 'TAS kt', 'Rate fpm', 'Flow gph']} />
      <TRow
        flex={[1.1, 1, 1, 1]}
        align={['left', 'right', 'right', 'right']}
        cells={[
          'Climb',
          <NumInput key="a" label="Climb speed" value={ac.climbTas} fallback={perf.climbTas} onChange={(v) => setAc({ climbTas: v })} width={60} />,
          <NumInput key="b" label="Climb rate" value={ac.climbFpm} fallback={perf.climbFpm} onChange={(v) => setAc({ climbFpm: v })} width={60} />,
          <NumInput key="c" label="Climb fuel flow" value={ac.climbGph} fallback={perf.climbGph} onChange={(v) => setAc({ climbGph: v })} width={60} />,
        ]}
      />
      <TRow
        flex={[1.1, 1, 1, 1]}
        align={['left', 'right', 'right', 'right']}
        cells={[
          'Cruise',
          <NumInput key="a" label="Cruise speed" value={ac.tas} onChange={(v) => setAc({ tas: v || perf.tas })} width={60} />,
          <Text key="b" style={styles.level}>
            level
          </Text>,
          <NumInput key="c" label="Cruise fuel flow" value={ac.fuelBurnGph} onChange={(v) => setAc({ fuelBurnGph: v })} width={60} />,
        ]}
      />
      <TRow
        flex={[1.1, 1, 1, 1]}
        align={['left', 'right', 'right', 'right']}
        cells={[
          'Descent',
          <NumInput key="a" label="Descent speed" value={ac.descentTas} fallback={perf.descentTas} onChange={(v) => setAc({ descentTas: v })} width={60} />,
          <NumInput key="b" label="Descent rate" value={ac.descentFpm} fallback={perf.descentFpm} onChange={(v) => setAc({ descentFpm: v })} width={60} />,
          <NumInput key="c" label="Descent fuel flow" value={ac.descentGph} fallback={perf.descentGph} onChange={(v) => setAc({ descentGph: v })} width={60} />,
        ]}
      />
      <Note>Type your aircraft's figures from its performance charts (POH). Climb and descent fuel default to the cruise flow.</Note>
      <CruiseTable ac={ac} perf={perf} cruiseAltFt={plan.cruiseAltFt} onChange={(rows) => setAc({ cruiseTable: rows })} />

      {waypoints.length < 2 ? (
        <Empty>Add a departure and a destination first.</Empty>
      ) : !plan.cruiseAltFt ? (
        <Empty>Set a cruise altitude (here or under Altitudes) to work out climb, cruise and descent in the winds aloft.</Empty>
      ) : !profile || !totals ? (
        <Note tone="warn">This flight can't be worked out: the wind is stronger than the aircraft somewhere on the route.</Note>
      ) : (
        <>
          <SideView profile={profile} waypoints={waypoints} />
          <TRow header flex={[1.2, 1, 1, 1, 1.2, 1.1]} cells={['Phase', 'Dist', 'Time', 'GS', 'Wind', 'Fuel']} />
          {PHASES.map(([k, label]) => {
            const ph = profile.phases[k];
            if (!(ph.minutes > 0)) return null;
            return (
              <TRow
                key={k}
                flex={[1.2, 1, 1, 1, 1.2, 1.1]}
                cells={[label, nmText(ph.dist), timeText(ph.minutes), ph.gs == null ? '–' : `${Math.round(ph.gs)} kt`, <Text key="w" style={[styles.cell, { color: windColor(ph.windComp) }]}>{windText(ph.windComp)}</Text>, gal(ph.fuel)]}
              />
            );
          })}
          <TRow bold flex={[1.2, 1, 1, 1, 1.2, 1.1]} cells={['Total', nmText(totals.dist), timeText(totals.minutes), `${Math.round((totals.dist / totals.minutes) * 60)} kt`, '', gal(totals.fuel)]} />
          <Note>
            {profile.withWind ? `Winds at the altitude flown, ${forecastNote(winds)}.` : winds.error || 'Loading winds aloft… (no wind until then).'}
            {!profile.reachedCruise ? ` Too short to reach ${plan.cruiseAltFt.toLocaleString('en-US')} ft: tops out near ${profile.topAltFt.toLocaleString('en-US')} ft.` : ''} No taxi, run-up or pattern; constant rates. Very approximate, planning reference only.
          </Note>
        </>
      )}
    </View>
  );
}

type AltRow =
  | { level: (typeof ALT_LEVELS)[number]; state: 'low' | 'error' | 'loading' }
  | { level: (typeof ALT_LEVELS)[number]; state: 'ok'; minutes: number; gs: number; comp: number; fuel: number | null; temp: number | null; reached: boolean };

/** The whole flight at each winds aloft altitude, using the forecast closest to now. */
export function AltitudesSection({ plan, waypoints, perf, winds, elev, onChange }: Omit<PanelProps, 'profile'> & { elev: { dep: number; arr: number } }) {
  const enough = waypoints.length > 1;
  const { grids, error, windAt } = winds;
  const tas = perf.tas;
  const burn = perf.cruiseGph;
  const rows = useMemo<AltRow[]>(() => {
    if (!enough) return [];
    const mid = waypoints[Math.floor(waypoints.length / 2)];
    // Under 1,000 ft above the higher airport: not a cruise altitude (terrain between isn't checked).
    const floor = Math.max(elev.dep || 0, elev.arr || 0) + 1000;
    return ALT_LEVELS.map((l): AltRow => {
      if (l.ft < floor) return { level: l, state: 'low' };
      const g = grids[l.id];
      if (!g || g === 'error') return { level: l, state: g ? 'error' : 'loading' };
      if (!windAt) return { level: l, state: 'loading' };
      const r = flyProfile({ points: waypoints, cruiseAltFt: l.ft, depElevFt: elev.dep, arrElevFt: elev.arr, perf, windAt });
      if (!r) return { level: l, state: 'error' };
      const gs = (r.totals.dist / r.totals.minutes) * 60;
      const t = mid ? windAt(mid.lon, mid.lat, l.ft)?.temp : null;
      return { level: l, state: 'ok', minutes: r.totals.minutes, gs, comp: r.phases.cruise.windComp ?? gs - tas, fuel: r.totals.fuel, temp: t != null && Number.isFinite(t) ? t : null, reached: r.reachedCruise };
    });
  }, [enough, grids, windAt, waypoints, perf, elev.dep, elev.arr, tas]);

  if (!enough) return <Empty>Add a departure and a destination to compare cruise altitudes with the forecast winds along the route.</Empty>;

  const done = rows.filter((r): r is Extract<AltRow, { state: 'ok' }> => r.state === 'ok');
  const best = done.length ? done.reduce((a, b) => (b.minutes < a.minutes ? b : a)) : null;
  // Least fuel only when fuel flows are set; with a higher climb flow it can be a lower altitude than the fastest.
  const fuelled = done.filter((r) => r.fuel != null);
  const leanest = fuelled.length ? fuelled.reduce((a, b) => ((b.fuel as number) < (a.fuel as number) ? b : a)) : null;
  const cols = burn && burn > 0 ? [1.5, 1.1, 0.9, 1, 1, 0.8] : [1.5, 1.1, 0.9, 1, 0.8];

  return (
    <View>
      {error ? (
        <Note tone="warn">
          {error}
        </Note>
      ) : null}
      <TRow header flex={cols} cells={burn && burn > 0 ? ['Altitude', 'Cruise wind', 'GS', 'Time', 'Fuel', 'Temp'] : ['Altitude', 'Cruise wind', 'GS', 'Time', 'Temp']} />
      {rows.map((r) => {
        const chosen = plan.cruiseAltFt === r.level.ft;
        const low = r.state === 'low';
        const name = r.level.ft >= 18000 ? r.level.label : fmtFt(r.level.ft);
        const tags = [r === best ? 'Fastest' : '', r === leanest ? 'Least fuel' : '', r.state === 'ok' && !r.reached ? 'Not reached' : ''].filter(Boolean).join(' · ');
        const first = (
          <View key="n">
            <Text style={[styles.cell, { textAlign: 'left', fontWeight: chosen ? '700' : '400', color: low ? COLORS.faint : chosen ? COLORS.sky : COLORS.ink }]}>
              {chosen ? '● ' : '○ '}
              {name}
            </Text>
            {tags ? <Text style={styles.tag}>{tags}</Text> : null}
          </View>
        );
        const onPress = low && !chosen ? undefined : () => onChange({ cruiseAltFt: chosen ? null : r.level.ft });
        if (r.state !== 'ok') {
          return <TRow key={r.level.id} flex={[1.5, 4]} onPress={onPress} highlight={chosen} cells={[first, <Text key="s" style={[styles.tag, { textAlign: 'right' }]}>{low ? 'Too low for this route' : r.state === 'loading' && !error ? 'Loading…' : 'No forecast'}</Text>]} />;
        }
        return (
          <TRow
            key={r.level.id}
            flex={cols}
            onPress={onPress}
            highlight={chosen}
            cells={[
              first,
              <Text key="w" style={[styles.cell, { color: windColor(r.comp) }]}>{windText(r.comp)}</Text>,
              `${Math.round(r.gs)} kt`,
              timeText(r.minutes),
              ...(burn && burn > 0 ? [gal(r.fuel)] : []),
              r.temp === null ? '–' : `${Math.round(r.temp)}°C`,
            ]}
          />
        );
      })}
      <Note>
        Climb at {perf.climbTas} kt / {perf.climbFpm} fpm, cruise at {tas} kt, descent at {perf.descentTas} kt / {perf.descentFpm} fpm (change under Profile), each in the winds at the altitude flown. Winds: {forecastNote(winds)}. Temperature is mid-route at that
        altitude. Tap a row to make it the cruise altitude. Very approximate; planning reference only.
      </Note>
    </View>
  );
}

const styles = StyleSheet.create({
  tableButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 12, paddingTop: 8 },
  sideWrap: { marginHorizontal: 12, marginTop: 12, marginBottom: 6 },
  sideAlt: { fontSize: 11, color: COLORS.muted, marginBottom: 2 },
  side: { height: 110, flexDirection: 'row', alignItems: 'flex-end', backgroundColor: '#eaf3fc', borderRadius: 8, overflow: 'hidden', borderBottomWidth: 1, borderBottomColor: COLORS.rule },
  bar: { flex: 1, backgroundColor: '#9cc4ea', borderTopWidth: 2, borderTopColor: COLORS.sky },
  mark: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: COLORS.sky, opacity: 0.6 },
  axis: { height: 16, marginTop: 3 },
  axisText: { position: 'absolute', fontSize: 11, fontWeight: '700', color: COLORS.muted },
  marks: { gap: 2, marginTop: 4 },
  markText: { fontSize: 12, fontWeight: '600', color: COLORS.sky },
  level: { fontSize: 12, color: COLORS.faint, textAlign: 'right' },
  cell: { fontSize: 14, color: COLORS.ink, textAlign: 'right' },
  tag: { fontSize: 11, color: COLORS.muted },
});
