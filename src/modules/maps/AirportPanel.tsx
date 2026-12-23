import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type GestureResponderHandlers, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { openChart } from './ChartViewer';
import RunwaySketch from './RunwaySketch';

import {
  agoWords,
  airportZone,
  attendanceWords,
  categoryFrom,
  clockWords,
  cloudLines,
  decodeMetar,
  formatTaf,
  loadAirportCharts,
  loadAirportInfo,
  loadDaily,
  loadMos,
  loadNotams,
  loadStationWeather,
  loadSupplement,
  officialFrequencies,
  parseTaf,
  runwayWinds,
  visibilityWords,
  weatherWords,
  windWords,
  type AirportCharts,
  type AirportInfo,
  type DailyResult,
  type MosHour,
  type MosResult,
  type NotamsResult,
  type StationWeather,
  type Supplement,
  type SupplementComms,
  type TafPeriod,
} from './aviation';

/**
 * The airport screen, opened by tapping an airport or METAR station or picking one in search.
 * Same content as the website's airport page: flight category, wind, ceiling and visibility up
 * top, then Airport info (frequencies, services, Chart Supplement), Weather (METAR and TAF),
 * NOTAMs and Runways (with wind components). Airport info and runways work offline once that
 * airport's region file is saved; weather and NOTAMs show the last saved copy without signal.
 */
const CAT_COLORS: Record<string, string> = { VFR: '#2E9E54', MVFR: '#2F73C4', IFR: '#C0392B', LIFR: '#B5389E' };

/** What "Direct to" and "Add to route" hand back. */
export type AirportTarget = { ident: string; name: string; lon: number; lat: number; elevation: number | null };

type Tab = 'info' | 'metar' | 'taf' | 'mos' | 'forecast' | 'notams' | 'runways' | 'proc';
const TABS: [Tab, string][] = [
  ['info', 'Info'],
  ['metar', 'METAR'],
  ['taf', 'TAF'],
  ['mos', 'MOS'],
  ['forecast', 'Forecast'],
  ['notams', 'NOTAMs'],
  ['runways', 'Runways'],
  ['proc', 'Procedures'],
];

/** undefined while loading, null when it failed. */
function useLoaded<T>(load: (id: string) => Promise<T>, id: string) {
  const [state, setState] = useState<{ id: string; value: T | null | undefined }>({ id, value: undefined });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setState({ id, value: undefined });
    load(id).then(
      (value) => live && setState({ id, value }),
      () => live && setState({ id, value: null }),
    );
    return () => {
      live = false;
    };
  }, [load, id, attempt]);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  return [state.id === id ? state.value : undefined, retry] as const;
}

const fmt = (n: number | null | undefined) => (n == null ? '' : Math.round(n).toLocaleString());

export default function AirportPanel({
  ident,
  onClose,
  onDirectTo,
  onAddToRoute,
  compact = false,
  dragHandlers,
}: {
  ident: string;
  onClose: () => void;
  onDirectTo?: (a: AirportTarget) => void;
  onAddToRoute?: (a: AirportTarget) => void;
  /** Phones: a slimmer header (one-line weather, smaller buttons). */
  compact?: boolean;
  /** When the page is a draggable sheet: drag the header (and its handle) to resize it. */
  dragHandlers?: GestureResponderHandlers;
}) {
  const [tab, setTab] = useState<Tab>('info');
  // The header shrinks to one line while the details are scrolled, giving them the room.
  const [collapsed, setCollapsed] = useState(false);
  const onBodyScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y;
    setCollapsed((c) => (c ? y > 4 : y > 28));
  }, []);
  const [info] = useLoaded<AirportInfo | null>(loadAirportInfo, ident);
  const [weather, retryWeather] = useLoaded<StationWeather>(loadStationWeather, ident);
  const [notams, retryNotams] = useLoaded<NotamsResult>(loadNotams, ident);
  const [supplement, retrySupplement] = useLoaded<Supplement>(loadSupplement, ident);
  const [charts, retryCharts] = useLoaded<AirportCharts | null>(loadAirportCharts, ident);

  const metar = weather?.metar ?? null;
  const decoded = useMemo(() => decodeMetar(metar?.raw), [metar]);
  const taf = useMemo(() => parseTaf(weather?.taf?.raw), [weather]);
  const winds = useMemo(() => runwayWinds(info?.runways, decoded?.wind), [info, decoded]);
  const category = metar?.category || categoryFrom(decoded) || null;
  const tz = airportZone(info?.region);
  const vis = metar ? visibilityWords(metar.raw.split(/\sRMK\s/)[0].split(/\s+/)) : '';
  const ceiling = decoded?.ceilingFt != null ? `${fmt(decoded.ceilingFt)} ft` : decoded ? 'None' : '';
  const place = [info?.city, info?.region].filter(Boolean).join(', ');
  const activeNotams = notams?.notams?.length ?? 0;
  const target: AirportTarget | null =
    info && info.lon != null && info.lat != null
      ? { ident: info.ident || ident, name: info.name, lon: info.lon, lat: info.lat, elevation: info.elevation }
      : null;

  return (
    <View style={styles.panel} accessibilityLabel={`${ident} airport`}>
      <View style={[styles.header, (compact || collapsed) && styles.headerCompact]} {...dragHandlers}>
        {dragHandlers ? <View style={styles.handle} /> : null}
        <View style={styles.headerTop}>
          <Text style={[styles.ident, (compact || collapsed) && styles.identCompact]}>{info?.ident || ident}</Text>
          <View style={[styles.catChip, { backgroundColor: category ? CAT_COLORS[category] ?? '#64748b' : '#64748b' }]}>
            <Text style={styles.catText}>{category || 'No METAR'}</Text>
          </View>
          <View style={styles.flex} />
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close airport">
            <Text style={styles.closeText}>Done</Text>
          </Pressable>
        </View>
        {!collapsed && (
        <View style={styles.nameRow}>
          <View style={styles.flex}>
            <Text style={styles.name} numberOfLines={2}>
              {info?.name || (info === undefined ? 'Loading…' : '')}
            </Text>
            {(place || info?.elevation != null) && (
              <Text style={styles.place}>
                {place}
                {info?.elevation != null ? `${place ? ' · ' : ''}${fmt(info.elevation)}' MSL` : ''}
              </Text>
            )}
          </View>
          {info?.runways?.length ? (
            <Pressable onPress={() => setTab('runways')} accessibilityRole="button" accessibilityLabel="Runway layout. Opens Runways.">
              <RunwaySketch runways={info.runways} size={64} highlight={winds[0]?.ident} />
            </Pressable>
          ) : null}
        </View>
        )}
        {compact || collapsed ? (
          // One line of weather instead of three boxes.
          <Text style={styles.kpiLine} numberOfLines={1}>
            {[
              `Wind ${decoded?.wind ? windWords(decoded.wind).replace(' at ', ' ').replace(' kts', ' kt') : '—'}`,
              `Ceiling ${ceiling || '—'}`,
              `Vis ${vis || '—'}`,
            ].join('   ·   ')}
          </Text>
        ) : (
          <View style={styles.kpis}>
            <Kpi label="Wind" value={decoded?.wind ? windWords(decoded.wind).replace(' at ', ' ').replace(' kts', ' kt') : '—'} />
            <Kpi label="Ceiling" value={ceiling || '—'} />
            <Kpi label="Visibility" value={vis || '—'} />
          </View>
        )}
        {(onDirectTo || onAddToRoute) && (
          <View style={[styles.actions, (compact || collapsed) && styles.actionsCompact]}>
            {onDirectTo && (
              <Pressable
                disabled={!target}
                onPress={() => target && onDirectTo(target)}
                style={[styles.actionBtn, (compact || collapsed) && styles.actionBtnCompact, styles.actionSolid, !target && styles.actionOff]}
                accessibilityRole="button"
                accessibilityLabel={`Direct to ${ident}`}
              >
                <Text style={styles.actionSolidText}>Direct to</Text>
              </Pressable>
            )}
            {onAddToRoute && (
              <Pressable
                disabled={!target}
                onPress={() => target && onAddToRoute(target)}
                style={[styles.actionBtn, (compact || collapsed) && styles.actionBtnCompact, styles.actionOutline, !target && styles.actionOff]}
                accessibilityRole="button"
                accessibilityLabel={`Add ${ident} to route`}
              >
                <Text style={styles.actionOutlineText}>Add to route</Text>
              </Pressable>
            )}
          </View>
        )}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabBar} contentContainerStyle={styles.tabs}>
        {TABS.map(([key, label]) => (
          <Pressable
            key={key}
            onPress={() => setTab(key)}
            style={[styles.tab, tab === key && styles.tabOn]}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === key }}
          >
            <Text style={[styles.tabText, tab === key && styles.tabTextOn]}>
              {label}
              {key === 'notams' && activeNotams ? ` (${activeNotams})` : ''}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

      <ScrollView style={styles.flex} contentContainerStyle={styles.body} onScroll={onBodyScroll} scrollEventThrottle={32}>
        {tab === 'info' && <InfoTab info={info} supplement={supplement} onRetry={retrySupplement} />}
        {tab === 'metar' && <MetarTab weather={weather} decoded={decoded} onRetry={retryWeather} />}
        {tab === 'taf' && <TafTab weather={weather} taf={taf} tz={tz} onRetry={retryWeather} />}
        {tab === 'mos' && <MosTab ident={ident} tz={tz} />}
        {tab === 'forecast' && <ForecastTab ident={ident} info={info} />}
        {tab === 'notams' && <NotamsTab result={notams} onRetry={retryNotams} international={isInternational(info?.region, ident)} />}
        {tab === 'runways' && <RunwaysTab info={info} winds={winds} wind={decoded?.wind} diagram={charts?.diagrams?.[0] ?? null} airport={charts?.key ?? ident} />}
        {tab === 'proc' && <ProceduresTab charts={charts} region={info?.region} onRetry={retryCharts} />}
        <Text style={styles.disclaimer}>
          For planning reference. Not for navigation. Weather: NOAA Aviation Weather Center, not an official briefing.
        </Text>
      </ScrollView>
    </View>
  );
}

/* ---------- Tabs ---------- */

function InfoTab({ info, supplement, onRetry }: { info: AirportInfo | null | undefined; supplement: Supplement | null | undefined; onRetry: () => void }) {
  const faa = supplement?.available ? supplement.airport : undefined;
  const s = faa?.services;
  const comms = faa?.details?.comms;
  // US frequencies come only from the FAA (the airport files leave them out), like the website.
  const official = officialFrequencies(supplement);
  const freqs = official ?? info?.frequencies ?? [];
  return (
    <>
      <H>Communications</H>
      {freqs.length ? (
        freqs.map((f, i) => (
          <KV key={`${f.type}-${f.mhz}-${i}`} label={f.description && f.description !== f.type ? f.description : f.type}>
            <Text style={styles.mono}>{Number(f.mhz).toFixed(3)}</Text>
          </KV>
        ))
      ) : (
        info === undefined || supplement === undefined ? (
          <Loading />
        ) : supplement === null ? (
          <Unavailable what="Frequencies" onRetry={onRetry} />
        ) : (
          <Muted>No frequencies on file.</Muted>
        )
      )}
      {!official && freqs.length > 0 && supplement !== undefined ? <Note>Frequencies are community data, not official.</Note> : null}
      <FaaComms c={comms} />
      <NearbyCenter list={comms?.nearby_center} />

      <H>Services (FAA Chart Supplement)</H>
      {supplement === undefined && <Loading />}
      {supplement === null && <Unavailable what="Chart Supplement" onRetry={onRetry} />}
      {supplement && !faa && <Muted>{supplement.reason || 'Not in the FAA Chart Supplement (US airports only).'}</Muted>}
      {s && (
        <>
          {s.fuel?.length ? <KV label="Fuel">{s.fuel.join(', ')}</KV> : null}
          {s.attendance?.length ? <KV label="Attended">{s.attendance.map(attendanceWords).join('\n')}</KV> : null}
          {s.tower ? <KV label="Tower">{s.tower}</KV> : null}
          {s.lighting ? <KV label="Lighting">{s.lighting}</KV> : null}
          {s.beacon ? <KV label="Beacon">{s.beacon}</KV> : null}
          {s.oxygen_bottled || s.oxygen_bulk ? (
            <KV label="Oxygen">{[s.oxygen_bottled && `Bottled: ${s.oxygen_bottled}`, s.oxygen_bulk && `Bulk: ${s.oxygen_bulk}`].filter(Boolean).join('\n')}</KV>
          ) : null}
          {s.airframe_repair ? <KV label="Airframe repair">{s.airframe_repair}</KV> : null}
          {s.powerplant_repair ? <KV label="Powerplant repair">{s.powerplant_repair}</KV> : null}
          {s.storage?.length ? <KV label="Storage">{s.storage.join(', ')}</KV> : null}
          {s.landing_fee ? <KV label="Landing fee">{s.landing_fee}</KV> : null}
          {s.customs ? <KV label="Customs">{s.customs}</KV> : null}
          {s.contacts?.map((c, i) => (
            <KV key={`contact-${i}`} label={c.role || 'Contact'}>
              {[c.name, c.phone].filter(Boolean).join('\n')}
            </KV>
          ))}
          {s.remarks?.length ? (
            <>
              <H>Remarks</H>
              {s.remarks.map((r, i) => (
                <Text key={`remark-${i}`} style={styles.remark}>
                  {r.topic ? `${r.topic}: ` : ''}
                  {r.text}
                </Text>
              ))}
            </>
          ) : null}
        </>
      )}

      {faa?.pages?.length ? (
        <>
          <H aside={faa.edition ? `Edition ${faa.edition}` : undefined}>Chart Supplement pages</H>
          {faa.pages.map((p, i) => (
            <Pressable
              key={`${p.url}-${i}`}
              onPress={() => openChart(p.url, `Chart Supplement · ${p.name}`)}
              style={styles.linkRow}
              accessibilityRole="link"
            >
              <Text style={styles.link}>
                {p.name}
                {p.following ? ' (continued)' : ''}
              </Text>
            </Pressable>
          ))}
          {supplement?.expired ? <Muted>This edition has expired; check the current Chart Supplement before flight.</Muted> : null}
        </>
      ) : null}

      {info && (
        <>
          <H>Position</H>
          <KV label="Coordinates">
            {info.lat?.toFixed(4)}, {info.lon?.toFixed(4)}
          </KV>
        </>
      )}
    </>
  );
}

function MetarTab({
  weather,
  decoded,
  onRetry,
}: {
  weather: StationWeather | null | undefined;
  decoded: ReturnType<typeof decodeMetar>;
  onRetry: () => void;
}) {
  if (weather === undefined) return <Loading />;
  if (weather === null) return <Unavailable what="Weather" onRetry={onRetry} />;
  const metar = weather.metar;
  const now = Date.now();
  const observed = metar?.observedAt ? Date.parse(metar.observedAt) : NaN;
  return (
    <>
      {weather.stale && (
        <Note>
          No signal: showing the copy saved {weather.savedAt ? agoWords(weather.savedAt, now) : 'earlier'}.
        </Note>
      )}
      <H aside={Number.isFinite(observed) ? agoWords(observed, now) : undefined}>
        Current conditions{metar?.station ? ` · ${metar.station}` : ''}
      </H>
      {!metar ? (
        <Muted>No METAR for this airport.</Muted>
      ) : (
        <>
          {metar.distanceKm ? <Muted>From the nearest reporting station, {Math.round(metar.distanceKm)} km away.</Muted> : null}
          {decoded?.wind ? <KV label="Wind">{windWords(decoded.wind)}</KV> : null}
          {decoded?.visibility ? <KV label="Visibility">{decoded.visibility.text}</KV> : null}
          {decoded?.weather?.length ? <KV label="Weather">{decoded.weather.map(weatherWords).join(', ')}</KV> : null}
          {decoded?.clouds?.length ? <KV label="Clouds (AGL)">{cloudLines(decoded.clouds).join('\n')}</KV> : null}
          {decoded?.tempC != null ? (
            <KV label="Temperature">
              {decoded.tempC}°C{decoded.dewC != null ? ` · dew point ${decoded.dewC}°C` : ''}
            </KV>
          ) : null}
          {decoded?.altimeter ? <KV label="Altimeter">{decoded.altimeter}</KV> : null}
          <Text style={[styles.mono, styles.raw]}>{metar.raw}</Text>
        </>
      )}
    </>
  );
}

function TafTab({
  weather,
  taf,
  tz,
  onRetry,
}: {
  weather: StationWeather | null | undefined;
  taf: ReturnType<typeof parseTaf>;
  tz: string | undefined;
  onRetry: () => void;
}) {
  if (weather === undefined) return <Loading />;
  if (weather === null) return <Unavailable what="Weather" onRetry={onRetry} />;
  const now = Date.now();
  return (
    <>
      {weather.stale && (
        <Note>
          No signal: showing the copy saved {weather.savedAt ? agoWords(weather.savedAt, now) : 'earlier'}.
        </Note>
      )}
      <H aside={taf?.periods?.[0] ? `times ${zoneOf(taf.periods[0].from, tz)}` : undefined}>Forecast (TAF){weather.taf?.station ? ` · ${weather.taf.station}` : ''}</H>
      {!weather.taf ? (
        <Muted>No TAF for this airport.</Muted>
      ) : (
        <>
          {taf?.periods?.map((p, i) => <Period key={i} p={p} tz={tz} now={now} />)}
          <Text style={[styles.mono, styles.raw]}>{formatTaf(weather.taf.raw)}</Text>
        </>
      )}
    </>
  );
}

/* MOS: compact hourly table (port of the website's MosForecast). */

const MOS_CEILING: Record<number, string> = { 1: '<200', 2: '2–400', 3: '5–900', 4: '1–1.9k', 5: '2–3k', 6: '3.1–6.5k', 7: '6.6–12k', 8: '12k+' };
const MOS_VIS: Record<number, string> = { 1: '<½', 2: '½–1', 3: '1–2', 4: '2–3', 5: '3–5', 6: '6', 7: '6+' };

function hourIn(ms: number, tz: string | undefined) {
  try {
    return new Date(ms).toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric' }).replace(' ', '');
  } catch {
    return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric' }).replace(' ', '');
  }
}
function dayIn(ms: number, tz: string | undefined) {
  try {
    return new Date(ms).toLocaleDateString('en-US', { timeZone: tz, weekday: 'short' });
  } catch {
    return new Date(ms).toLocaleDateString('en-US', { weekday: 'short' });
  }
}

const savedNote = (r: { stale?: boolean; savedAt?: number }) =>
  r.stale ? <Note>No signal: showing the copy saved {r.savedAt ? agoWords(r.savedAt) : 'earlier'}.</Note> : null;

function MosTab({ ident, tz }: { ident: string; tz: string | undefined }) {
  const [result, retry] = useLoaded<MosResult>(loadMos, ident);
  if (result === undefined) return <Muted>Loading MOS… The first request after a new model run can take a few seconds.</Muted>;
  if (result === null || !result.available) return <Unavailable what="MOS" onRetry={retry} />;
  const mos = result.mos;
  if (!mos?.hours?.length) return <Muted>No MOS station within 60 km of {ident}. MOS covers about 2,300 US airports.</Muted>;

  const now = Date.now();
  const hours = mos.hours.map((h) => ({ ...h, at: Date.parse(h.time) })).filter((h) => h.at > now - 90 * 60e3);
  if (!hours.length) return <Muted>The latest MOS run has expired. A new one is due shortly.</Muted>;
  const issued = Date.parse(mos.issued_at);
  const pct = (x: { chance?: number | null } | null | undefined) => (x?.chance != null ? `${x.chance}%` : '');
  const rows: [string, (h: MosHour) => string][] = [
    ['Category', (h) => h.category || '–'],
    ['Wind', (h) => (h.wind?.speed_kt == null ? '–' : h.wind.speed_kt === 0 ? 'Calm' : `${String(h.wind.direction ?? 0).padStart(3, '0')}°\n${h.wind.speed_kt} kt`)],
    ['Ceiling ft', (h) => MOS_CEILING[h.ceiling?.code ?? -1] || '–'],
    ['Vis SM', (h) => MOS_VIS[h.visibility?.code ?? -1] || '–'],
    ['Clouds', (h) => h.clouds?.code || '–'],
  ];
  if (hours.some((h) => h.obstruction)) rows.push(['Obstruct.', (h) => h.obstruction?.code || '']);
  rows.push(['Temp °F', (h) => `${h.temp_f ?? '–'}`], ['Dew pt °F', (h) => `${h.dewpoint_f ?? '–'}`], ['Precip 6h', (h) => pct(h.precip_6h)]);
  if (hours.some((h) => h.tstorm_6h?.chance)) rows.push(['T-storm 6h', (h) => pct(h.tstorm_6h)]);
  rows.push(['Hi / Lo °F', (h) => (h.high_f != null ? `H ${h.high_f}` : h.low_f != null ? `L ${h.low_f}` : '')]);

  return (
    <>
      {savedNote(result)}
      <H aside={Number.isFinite(issued) ? `issued ${agoWords(issued, now)}` : undefined}>
        MOS{mos.station ? ` · ${mos.station}` : ''}
        {mos.distance_km ? ` · ${Math.round(mos.distance_km)} km away` : ''}
      </H>
      <View style={styles.mosWrap}>
        <View style={styles.mosLabels}>
          <View style={styles.mosHead} />
          {rows.map(([label]) => (
            <View key={label} style={styles.mosRow}>
              <Text style={styles.mosLabel}>{label}</Text>
            </View>
          ))}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator style={styles.flex}>
          <View>
            <View style={styles.mosHeadRow}>
              {hours.map((h, i) => {
                const day = dayIn(h.at, tz);
                const newDay = i === 0 || day !== dayIn(hours[i - 1].at, tz);
                return (
                  <View key={h.time} style={[styles.mosCell, styles.mosHead, newDay && i > 0 && styles.mosDay]}>
                    <Text style={styles.mosDayText}>{newDay ? day : ' '}</Text>
                    <Text style={styles.mosHourText}>{hourIn(h.at, tz)}</Text>
                  </View>
                );
              })}
            </View>
            {rows.map(([label, cell]) => (
              <View key={label} style={styles.mosHeadRow}>
                {hours.map((h, i) => {
                  const text = cell(h);
                  const newDay = i > 0 && dayIn(h.at, tz) !== dayIn(hours[i - 1].at, tz);
                  const cat = label === 'Category' ? CAT_COLORS[text] : undefined;
                  return (
                    <View key={h.time} style={[styles.mosCell, styles.mosRow, newDay && styles.mosDay]}>
                      <Text style={[styles.mosText, cat ? { color: cat, fontWeight: '700' } : null]}>{text}</Text>
                    </View>
                  );
                })}
              </View>
            ))}
          </View>
        </ScrollView>
      </View>
      <Note>
        {mos.model}, issued {clockWords(issued, tz)}. Computer guidance, not a forecaster's TAF. Ceiling in feet above ground,
        visibility in statute miles. Six-hour chances show at the end of their period.
      </Note>
    </>
  );
}

/* Daily forecast (port of the website's DailyForecast): day / night period rows. */

function ForecastTab({ ident, info }: { ident: string; info: AirportInfo | null | undefined }) {
  const pos = useMemo<[number, number] | null>(() => (info && info.lon != null && info.lat != null ? [info.lon, info.lat] : null), [info]);
  // Wait for the airport's position so the NWS fallback can be used.
  if (info === undefined) return <Loading />;
  return <ForecastBody key={ident} ident={ident} pos={pos} />;
}

function ForecastBody({ ident, pos }: { ident: string; pos: [number, number] | null }) {
  const load = useCallback((id: string) => loadDaily(id, pos), [pos]);
  const [result, retry] = useLoaded<DailyResult>(load, ident);
  const [open, setOpen] = useState<Record<number, boolean>>({});
  if (result === undefined) return <Muted>Loading forecast…</Muted>;
  if (result === null || !result.available) return <Unavailable what="The daily forecast" onRetry={retry} />;
  if (!result.covered) return <Muted>The National Weather Service doesn't forecast for {ident}. Daily forecasts cover US airports only.</Muted>;
  const periods = result.daily?.periods ?? [];
  if (!periods.length) return <Muted>No forecast for {ident}.</Muted>;
  const updated = result.daily?.updated_at ? Date.parse(result.daily.updated_at) : null;
  return (
    <>
      {savedNote(result)}
      {periods.map((p, i) => (
        <Pressable
          key={`${p.starts_at}-${i}`}
          onPress={() => p.detail && setOpen((o) => ({ ...o, [i]: !o[i] }))}
          style={[styles.day, !p.is_daytime && styles.night]}
          accessibilityRole="button"
          accessibilityState={{ expanded: Boolean(open[i]) }}
        >
          <View style={styles.dayTop}>
            <View style={styles.flex}>
              <Text style={styles.periodTime}>{p.name}</Text>
              <Text style={styles.periodLine}>{p.summary}</Text>
            </View>
            <View style={styles.dayRight}>
              <Text style={[styles.dayTemp, { color: p.is_daytime ? '#c2410c' : '#0369a1' }]}>
                {p.temperature != null ? `${p.is_daytime ? 'H' : 'L'} ${p.temperature}°${p.temperature_unit || 'F'}` : '–'}
              </Text>
              <Text style={styles.hAside}>
                {[p.precip_chance ? `${p.precip_chance}% precip` : null, p.wind_direction && p.wind_speed ? `${p.wind_direction} ${p.wind_speed}` : null]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
          </View>
          {open[i] && p.detail ? <Text style={styles.dayDetail}>{p.detail}</Text> : null}
        </Pressable>
      ))}
      <Note>
        National Weather Service point forecast for the airport{updated ? `, updated ${agoWords(updated)}` : ''}
        {result.via === 'browser' ? ' (fetched directly from NWS)' : ''}. Winds in mph at the surface. Tap a day for details.
      </Note>
    </>
  );
}

// "5:30 PM GMT+5:30 Tomorrow" -> "Tomorrow 5:30 PM": the zone is shown once in the TAF heading.
const ZONE = /^(GMT|UTC)([+-]\d{1,2}(:\d{2})?)?$|^[A-Z]{2,5}$/;
const shortClock = (ms: number | null | undefined, tz: string | undefined, now: number) => {
  const words = clockWords(ms, tz, now).split(' ');
  const zone = words.filter((w) => ZONE.test(w) && w !== 'AM' && w !== 'PM');
  const rest = words.filter((w) => !zone.includes(w));
  const day: string[] = rest.filter((w) => w === 'Tomorrow' || w === 'Yesterday');
  return [...day, ...rest.filter((w) => !day.includes(w))].join(' ');
};
/** The time zone abbreviation the TAF times are in ("GMT+5:30", "EST"). */
const zoneOf = (ms: number | null | undefined, tz: string | undefined) =>
  clockWords(ms, tz)
    .split(' ')
    .find((w) => ZONE.test(w) && w !== 'AM' && w !== 'PM') ?? '';

function Period({ p, tz, now }: { p: TafPeriod; tz: string | undefined; now: number }) {
  const c = p.conditions;
  // One line that wraps, instead of one line per item.
  const line = [
    c.wind ? windWords(c.wind) : null,
    c.visibility,
    c.weather?.length ? c.weather.map(weatherWords).join(', ') : null,
    c.clouds?.length ? cloudLines(c.clouds).join(', ') : null,
    c.shear ? `Wind shear ${c.shear}` : null,
  ]
    .filter(Boolean)
    .join('  ·  ');
  return (
    <View style={styles.period}>
      <View style={styles.periodHead}>
        <Text style={styles.periodTime}>
          {p.kind === 'BECMG' ? 'Becoming ' : ''}
          {shortClock(p.from, tz, now)} – {shortClock(p.to, tz, now)}
        </Text>
        {p.category ? (
          <View style={[styles.catChipSmall, { backgroundColor: CAT_COLORS[p.category] ?? '#64748b' }]}>
            <Text style={styles.catTextSmall}>{p.category}</Text>
          </View>
        ) : null}
      </View>
      {line ? <Text style={styles.periodLine}>{line}</Text> : null}
      {p.temporary?.map((t, i) => (
        <Text key={`t-${i}`} style={styles.periodTemp}>
          {t.label} {shortClock(t.from, tz, now)} – {shortClock(t.to, tz, now)}:{' '}
          {[t.conditions.wind ? windWords(t.conditions.wind) : null, t.conditions.visibility, t.conditions.weather?.map(weatherWords).join(', '), t.conditions.clouds?.length ? cloudLines(t.conditions.clouds).join(', ') : null]
            .filter(Boolean)
            .join('  ·  ')}
        </Text>
      ))}
    </View>
  );
}

/**
 * Outside the US: the region's country (from airport info), else the identifier (K = contiguous US,
 * PA/PH/PG/... = Alaska, Hawaii and the Pacific territories).
 */
function isInternational(region: string | null | undefined, ident: string): boolean {
  const country = (region || '').split('-')[0].toUpperCase();
  if (country) return country !== 'US';
  return !/^(K|PA|PH|PG|PJ|PK|PM|PO|PP|PW|TJ|TI)/.test(ident.toUpperCase());
}

function NotamsTab({
  result,
  onRetry,
  international,
}: {
  result: NotamsResult | null | undefined;
  onRetry: () => void;
  /** Airport outside the US: our NOTAMs come from the FAA and may be incomplete there. */
  international: boolean;
}) {
  if (result === undefined) return <Loading />;
  if (result === null) return <Unavailable what="NOTAMs" onRetry={onRetry} />;
  if (!result.available) return <Muted>{result.reason || 'NOTAMs are not available for this airport.'}</Muted>;
  const list = result.notams ?? [];
  return (
    <>
      {result.stale && <Note>No signal: showing NOTAMs saved {result.savedAt ? agoWords(result.savedAt) : 'earlier'}.</Note>}
      <H aside={international ? `International · ${list.length}` : `${list.length}`}>NOTAMs</H>
      {list.length === 0 && (
        <Muted>{international ? 'No NOTAMs on file for this airport. International NOTAMs here may be missing.' : 'No current NOTAMs.'}</Muted>
      )}
      {list.map((n, i) => (
        <View key={`${n.id ?? n.number ?? i}`} style={styles.notam}>
          <Text style={styles.notamHead}>
            {[n.number, n.category].filter(Boolean).join(' · ')}
          </Text>
          <Text style={styles.notamText}>{n.text || n.full_text}</Text>
          {(n.starts_at || n.ends_at || n.permanent) && (
            <Text style={styles.notamTime}>
              {n.starts_at ? `From ${new Date(n.starts_at).toUTCString().slice(5, 22)}Z` : ''}
              {n.permanent ? ' · Permanent' : n.ends_at ? ` · Until ${new Date(n.ends_at).toUTCString().slice(5, 22)}Z${n.estimated_end ? ' (est.)' : ''}` : ''}
            </Text>
          )}
        </View>
      ))}
      <Note>
        {international
          ? "International airport: these NOTAMs are the FAA's copy and can be incomplete. Check the country's official NOTAM office (its AIS) before flight."
          : 'Always check the official FAA NOTAM source before flight.'}
      </Note>
    </>
  );
}

function RunwaysTab({
  info,
  winds,
  wind,
  diagram,
  airport,
}: {
  info: AirportInfo | null | undefined;
  winds: ReturnType<typeof runwayWinds>;
  wind: Parameters<typeof RunwaySketch>[0]['wind'];
  diagram: { url: string; name: string } | null;
  airport: string;
}) {
  if (info === undefined) return <Loading />;
  if (!info?.runways?.length) return <Muted>{info === null ? 'Runways are not available offline yet.' : 'No runways on file.'}</Muted>;
  const best = winds[0]?.ident;
  return (
    <>
      <View style={styles.sketchBox}>
        <RunwaySketch runways={info.runways} size={260} labels highlight={best} wind={wind} />
        {diagram ? (
          <Pressable onPress={() => openChart(diagram.url, `${airport} Airport diagram`)} style={styles.diagramLink} accessibilityRole="link">
            <Text style={styles.link}>FAA airport diagram</Text>
          </Pressable>
        ) : null}
        <Text style={styles.sketchNote}>Drawn to scale, north up. The runway end most into the wind is green.</Text>
      </View>
      {winds.length > 0 && (
        <>
          <H aside="from the current METAR">Wind by runway</H>
          {winds.map((w) => (
            <KV key={w.ident} label={`Runway ${w.ident}${w.ident === best ? '  ★ best' : ''}`}>
              {w.head >= 0 ? `${Math.round(w.head)} kt headwind` : `${Math.round(-w.head)} kt tailwind`}
              {` · ${Math.round(Math.abs(w.cross))} kt crosswind from the ${w.from}`}
            </KV>
          ))}
        </>
      )}
      <H>Runways</H>
      {info.runways.map((r) => (
        <View key={r.name} style={styles.runway}>
          <Text style={styles.runwayName}>{r.name}</Text>
          <Text style={styles.runwayLine}>
            {[r.length ? `${fmt(r.length)} × ${fmt(r.width)} ft` : null, r.surface, r.lighted ? 'Lighted' : null].filter(Boolean).join(' · ')}
          </Text>
          {r.leDisp || r.heDisp ? (
            <Text style={styles.runwayLine}>
              Displaced threshold {[r.leDisp ? `${r.le}: ${fmt(r.leDisp)} ft` : null, r.heDisp ? `${r.he}: ${fmt(r.heDisp)} ft` : null].filter(Boolean).join(', ')}
            </Text>
          ) : null}
        </View>
      ))}
      <Note>Runway data: OurAirports community data, not official.</Note>
    </>
  );
}

/* ---------- Small pieces ---------- */

function ProceduresTab({
  charts,
  region,
  onRetry,
}: {
  charts: AirportCharts | null | undefined;
  region: string | undefined;
  onRetry: () => void;
}) {
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({ IAP: true });
  if (charts === undefined) return <Loading />;
  if (!charts) {
    const country = (region || '').split('-')[0];
    return (
      <>
        <Muted>
          {!country || country === 'US'
            ? 'No FAA charts for this airport (or the chart list could not be loaded).'
            : "Procedure charts aren't available for this region yet."}
        </Muted>
        {(!country || country === 'US') && (
          <Pressable onPress={onRetry} style={styles.linkRow} accessibilityRole="button">
            <Text style={styles.link}>Try again</Text>
          </Pressable>
        )}
      </>
    );
  }
  const q = filter.trim().toUpperCase();
  const match = (c: { name: string }) => !q || c.name.toUpperCase().includes(q);
  const total = charts.groups.reduce((n, g) => n + g.charts.length, 0);
  return (
    <>
      {charts.expired && <Muted>These charts are from an expired cycle ({charts.cycle}). Check current charts before flight.</Muted>}
      {charts.diagrams.length > 0 && <H>Airport diagram</H>}
      {charts.diagrams.map((c, i) => (
        <Pressable key={c.url} onPress={() => openChart(c.url, `${charts.key} ${c.name}`)} style={styles.linkRow} accessibilityRole="link">
          <Text style={styles.link}>{i === 0 ? 'Airport diagram' : c.name.toLowerCase()}</Text>
        </Pressable>
      ))}
      {total > 8 && (
        <View style={styles.searchRow}>
          <TextInput
            value={filter}
            onChangeText={setFilter}
            placeholder="Find a procedure (e.g. ILS 23)"
            placeholderTextColor="#94a3b8"
            autoCapitalize="characters"
            autoCorrect={false}
            clearButtonMode="while-editing"
            style={styles.search}
            accessibilityLabel="Find a procedure"
          />
        </View>
      )}
      {charts.groups.map((g) => {
        const list = g.charts.filter(match);
        if (!list.length) return null;
        const expanded = q ? true : Boolean(open[g.code]);
        return (
          <View key={g.code}>
            <Pressable
              onPress={() => setOpen((o) => ({ ...o, [g.code]: !o[g.code] }))}
              accessibilityRole="button"
              accessibilityState={{ expanded }}
            >
              <H aside={`${list.length} ${expanded ? '▾' : '▸'}`}>{g.label}</H>
            </Pressable>
            {expanded &&
              list.map((c) => (
                <Pressable key={c.url} onPress={() => openChart(c.url, `${charts.key} ${c.name}`)} style={styles.linkRow} accessibilityRole="link">
                  <Text style={styles.link}>{c.name}</Text>
                </Pressable>
              ))}
          </View>
        );
      })}
      <Muted>
        FAA d-TPP cycle {charts.cycle}, valid to {charts.validTo}. Charts you open are saved on this device for use without signal.
      </Muted>
    </>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.kpi}>
      <Text style={styles.kpiLabel}>{label}</Text>
      <Text style={styles.kpiValue} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </View>
  );
}

/** FAA communications next to the frequency list: tower hours, ATIS and weather phones, approach, Center, FSS. */
function FaaComms({ c }: { c: SupplementComms | null | undefined }) {
  if (!c) return null;
  const hours = (h?: string | null) => (h === '24' ? '24 hours' : h);
  const t = c.tower;
  const rows: [string, string | null | undefined][] = [
    ['Tower', t && [[t.call, t.type && t.type !== 'ATCT' ? `(${t.type})` : null].filter(Boolean).join(' '), hours(t.hours)].filter(Boolean).join(', ')],
    ...(c.atis ?? []).map((a): [string, string] => [`${a.name || 'ATIS'} info`, [hours(a.hours), a.phone].filter(Boolean).join(', ')]),
    ...(c.awos ?? []).map((w): [string, string] => [w.type || 'Weather', [w.phone, w.phone2].filter(Boolean).join(', ') || 'No phone']),
    ['Approach', c.approach && `${c.approach.call}${c.approach.provider ? ` (${c.approach.provider})` : ''}${c.approach.hours ? `, ${hours(c.approach.hours)}` : ''}`],
    ['Departure', c.departure],
    ['Center', c.artcc],
    ['Flight service', c.fss && [[c.fss.id, c.fss.name].filter(Boolean).join(' '), c.fss.phone].filter(Boolean).join(', ')],
    ['NOTAM file', c.notam_id],
  ];
  return (
    <>
      {rows.map(([label, value], i) => (value ? <KV key={i} label={label}>{value}</KV> : null))}
    </>
  );
}

/** Center outlets near the field, apart from the airport's own frequencies. */
function NearbyCenter({ list }: { list: SupplementComms['nearby_center'] }) {
  if (!list?.length) return null;
  return (
    <>
      <H>Nearby Center</H>
      {list.map((s, i) => (
        <KV key={`${s.name}-${i}`} label={`${s.center}\n${s.name} outlet, ${s.direction === 'On field' ? 'on field' : `${s.distance_nm} nm ${s.direction}`}`}>
          {s.frequencies.map((f) => `${Number(f.mhz).toFixed(3)}${f.band ? ` ${f.band}` : ''}`).join('\n')}
        </KV>
      ))}
      <Note>Center frequencies near this airport, not its own. Use the one ATC assigns.</Note>
    </>
  );
}

function H({ children, aside }: { children: ReactNode; aside?: string }) {
  return (
    <View style={styles.h}>
      <Text style={styles.hText}>{children}</Text>
      {aside ? <Text style={styles.hAside}>{aside}</Text> : null}
    </View>
  );
}

function KV({ label, children }: { label: string; children: ReactNode }) {
  return (
    <View style={styles.kv}>
      <Text style={styles.kvLabel}>{label}</Text>
      <Text style={styles.kvValue}>{children}</Text>
    </View>
  );
}

const Muted = ({ children }: { children: ReactNode }) => <Text style={styles.muted}>{children}</Text>;
const Note = ({ children }: { children: ReactNode }) => <Text style={styles.note}>{children}</Text>;
const Loading = () => (
  <View style={styles.loading}>
    <ActivityIndicator />
  </View>
);

function Unavailable({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <View style={styles.unavailable}>
      <Text style={styles.muted}>{what} could not be loaded. Check your connection.</Text>
      <Pressable onPress={onRetry} hitSlop={8} accessibilityRole="button">
        <Text style={styles.link}>Try again</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  panel: {
    width: 440,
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
  header: { backgroundColor: '#1565c0', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14, gap: 4 },
  headerTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sketchBox: { alignItems: 'center', paddingVertical: 12, backgroundColor: '#f8fafc', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#e2e8f0' },
  diagramLink: { paddingTop: 10 },
  sketchNote: { fontSize: 12, color: '#64748b', paddingTop: 6, paddingHorizontal: 16, textAlign: 'center' },
  ident: { fontSize: 28, fontWeight: '800', color: '#fff', letterSpacing: 0.5 },
  identCompact: { fontSize: 22 },
  headerCompact: { paddingTop: 8, paddingBottom: 10 },
  handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.6)', marginBottom: 6 },
  kpiLine: { color: '#fff', fontSize: 14, fontWeight: '600', marginTop: 4 },
  actionsCompact: { marginTop: 8, gap: 8 },
  actionBtnCompact: { paddingVertical: 6 },
  catChip: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 3 },
  catText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  closeText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  name: { color: '#fff', fontSize: 15 },
  place: { color: 'rgba(255,255,255,0.8)', fontSize: 13 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 10 },
  actionBtn: { flex: 1, borderRadius: 10, paddingVertical: 9, alignItems: 'center', borderWidth: 1.5 },
  actionSolid: { backgroundColor: '#fff', borderColor: '#fff' },
  actionSolidText: { color: '#1565c0', fontSize: 15, fontWeight: '800' },
  actionOutline: { backgroundColor: '#fff', borderColor: '#a0169f' },
  actionOutlineText: { color: '#a0169f', fontSize: 15, fontWeight: '800' },
  actionOff: { opacity: 0.45 },
  kpis: { flexDirection: 'row', gap: 8, marginTop: 8 },
  kpi: { flex: 1, backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: 10, padding: 8 },
  kpiLabel: { color: 'rgba(255,255,255,0.8)', fontSize: 11, fontWeight: '600', textTransform: 'uppercase' },
  kpiValue: { color: '#fff', fontSize: 16, fontWeight: '700', marginTop: 2 },
  tabBar: { flexGrow: 0, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#d6dbe1' },
  tabs: { paddingHorizontal: 8, paddingVertical: 8, gap: 6 },
  tab: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10 },
  tabOn: { backgroundColor: '#1976d2' },
  tabText: { fontSize: 15, fontWeight: '600', color: '#334155' },
  tabTextOn: { color: '#fff' },
  body: { paddingBottom: 24 },
  h: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 16,
    paddingVertical: 7,
    marginTop: 10,
  },
  hText: { fontSize: 12, fontWeight: '700', color: '#475569', textTransform: 'uppercase', letterSpacing: 0.5 },
  hAside: { fontSize: 12, color: '#64748b' },
  kv: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#eef1f4',
  },
  kvLabel: { width: 130, fontSize: 14, color: '#64748b' },
  kvValue: { flex: 1, fontSize: 15, color: '#0f172a' },
  mono: { fontFamily: 'Menlo', fontSize: 14, color: '#0f172a' },
  raw: { paddingHorizontal: 16, paddingVertical: 10, lineHeight: 20 },
  muted: { fontSize: 14, color: '#64748b', paddingHorizontal: 16, paddingVertical: 10 },
  note: { fontSize: 13, color: '#92400e', backgroundColor: '#fffbeb', paddingHorizontal: 16, paddingVertical: 8, marginTop: 8 },
  loading: { padding: 24, alignItems: 'center' },
  unavailable: { paddingVertical: 6, paddingRight: 16, gap: 4 },
  link: { fontSize: 15, fontWeight: '600', color: '#1976d2', paddingHorizontal: 16 },
  searchRow: { paddingHorizontal: 16, paddingVertical: 10 },
  search: {
    borderWidth: 1,
    borderColor: '#d0d5dc',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 15,
    color: '#0f172a',
    backgroundColor: '#f8fafc',
  },
  linkRow: { paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#eef1f4' },
  remark: { fontSize: 14, color: '#0f172a', paddingHorizontal: 16, paddingVertical: 6, lineHeight: 20 },
  period: { paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#eef1f4', gap: 3 },
  periodHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  periodTime: { flex: 1, fontSize: 15, fontWeight: '700', color: '#0f172a' },
  periodLine: { fontSize: 14, color: '#0f172a', lineHeight: 20 },
  periodTemp: { fontSize: 13, color: '#475569', fontStyle: 'italic' },
  catChipSmall: { flexShrink: 0, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2, marginTop: 1 },
  catTextSmall: { color: '#fff', fontSize: 12, fontWeight: '700' },
  notam: { paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#eef1f4', gap: 4 },
  notamHead: { fontSize: 13, fontWeight: '700', color: '#475569' },
  notamText: { fontFamily: 'Menlo', fontSize: 13, color: '#0f172a', lineHeight: 19 },
  notamTime: { fontSize: 12, color: '#64748b' },
  runway: { paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#eef1f4' },
  runwayName: { fontSize: 17, fontWeight: '700', color: '#0f172a' },
  runwayLine: { fontSize: 14, color: '#475569', marginTop: 2 },
  mosWrap: { flexDirection: 'row', paddingTop: 6 },
  mosLabels: { width: 78, paddingLeft: 12 },
  mosHeadRow: { flexDirection: 'row' },
  mosHead: { height: 36, justifyContent: 'flex-end' },
  mosRow: { height: 38, justifyContent: 'center', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#eef1f4' },
  mosCell: { width: 52, alignItems: 'center', paddingHorizontal: 2 },
  mosDay: { borderLeftWidth: 1, borderLeftColor: '#cbd5e1' },
  mosLabel: { fontSize: 12, color: '#64748b' },
  mosDayText: { fontSize: 10, color: '#64748b' },
  mosHourText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  mosText: { fontSize: 12, color: '#0f172a', textAlign: 'center' },
  day: { paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#eef1f4' },
  night: { backgroundColor: '#f1f5f9' },
  dayTop: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  dayRight: { alignItems: 'flex-end', maxWidth: 160 },
  dayTemp: { fontSize: 16, fontWeight: '800' },
  dayDetail: { fontSize: 13, color: '#475569', lineHeight: 19, marginTop: 6 },
  disclaimer: { fontSize: 11, color: '#94a3b8', paddingHorizontal: 16, paddingTop: 14 },
});
