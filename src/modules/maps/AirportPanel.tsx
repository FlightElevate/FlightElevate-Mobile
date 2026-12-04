import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { openChart } from './ChartViewer';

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
  loadNotams,
  loadStationWeather,
  loadSupplement,
  parseTaf,
  runwayWinds,
  visibilityWords,
  weatherWords,
  windWords,
  type AirportCharts,
  type AirportInfo,
  type NotamsResult,
  type StationWeather,
  type Supplement,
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

type Tab = 'info' | 'weather' | 'notams' | 'runways' | 'proc';
const TABS: [Tab, string][] = [
  ['info', 'Airport info'],
  ['weather', 'Weather'],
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

export default function AirportPanel({ ident, onClose }: { ident: string; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('info');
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

  return (
    <View style={styles.panel} accessibilityLabel={`${ident} airport`}>
      <View style={styles.header}>
        <View style={styles.headerTop}>
          <Text style={styles.ident}>{info?.ident || ident}</Text>
          <View style={[styles.catChip, { backgroundColor: category ? CAT_COLORS[category] ?? '#64748b' : '#64748b' }]}>
            <Text style={styles.catText}>{category || 'No METAR'}</Text>
          </View>
          <View style={styles.flex} />
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close airport">
            <Text style={styles.closeText}>Done</Text>
          </Pressable>
        </View>
        <Text style={styles.name} numberOfLines={2}>
          {info?.name || (info === undefined ? 'Loading…' : '')}
        </Text>
        {(place || info?.elevation != null) && (
          <Text style={styles.place}>
            {place}
            {info?.elevation != null ? `${place ? ' · ' : ''}${fmt(info.elevation)}' MSL` : ''}
          </Text>
        )}
        <View style={styles.kpis}>
          <Kpi label="Wind" value={decoded?.wind ? windWords(decoded.wind).replace(' at ', ' ').replace(' kts', ' kt') : '—'} />
          <Kpi label="Ceiling" value={ceiling || '—'} />
          <Kpi label="Visibility" value={vis || '—'} />
        </View>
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

      <ScrollView style={styles.flex} contentContainerStyle={styles.body}>
        {tab === 'info' && <InfoTab info={info} supplement={supplement} onRetry={retrySupplement} />}
        {tab === 'weather' && (
          <WeatherTab weather={weather} decoded={decoded} taf={taf} tz={tz} onRetry={retryWeather} />
        )}
        {tab === 'notams' && <NotamsTab result={notams} onRetry={retryNotams} />}
        {tab === 'runways' && <RunwaysTab info={info} winds={winds} />}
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
  const freqs = info?.frequencies ?? [];
  return (
    <>
      <H>Communications</H>
      {info === undefined ? (
        <Loading />
      ) : freqs.length ? (
        freqs.map((f, i) => (
          <KV key={`${f.type}-${f.mhz}-${i}`} label={f.description && f.description !== f.type ? f.description : f.type}>
            <Text style={styles.mono}>{Number(f.mhz).toFixed(3)}</Text>
          </KV>
        ))
      ) : (
        <Muted>{info === null ? 'Airport details are not available offline yet. Open this airport once with signal.' : 'No frequencies on file.'}</Muted>
      )}

      <H>Services (FAA Chart Supplement)</H>
      {supplement === undefined && <Loading />}
      {supplement === null && <Unavailable what="Chart Supplement" onRetry={onRetry} />}
      {supplement && !faa && <Muted>{supplement.reason || 'Not in the FAA Chart Supplement (US airports only).'}</Muted>}
      {s && (
        <>
          {s.fuel ? <KV label="Fuel">{s.fuel}</KV> : null}
          {s.attendance?.length ? <KV label="Attended">{s.attendance.map(attendanceWords).join('\n')}</KV> : null}
          {s.tower ? <KV label="Tower">{s.tower}</KV> : null}
          {s.lighting ? <KV label="Lighting">{s.lighting}</KV> : null}
          {s.beacon ? <KV label="Beacon">{s.beacon}</KV> : null}
          {s.oxygen_bottled || s.oxygen_bulk ? (
            <KV label="Oxygen">{[s.oxygen_bottled && `Bottled: ${s.oxygen_bottled}`, s.oxygen_bulk && `Bulk: ${s.oxygen_bulk}`].filter(Boolean).join('\n')}</KV>
          ) : null}
          {s.airframe_repair ? <KV label="Airframe repair">{s.airframe_repair}</KV> : null}
          {s.powerplant_repair ? <KV label="Powerplant repair">{s.powerplant_repair}</KV> : null}
          {s.storage ? <KV label="Storage">{s.storage}</KV> : null}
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

function WeatherTab({
  weather,
  decoded,
  taf,
  tz,
  onRetry,
}: {
  weather: StationWeather | null | undefined;
  decoded: ReturnType<typeof decodeMetar>;
  taf: ReturnType<typeof parseTaf>;
  tz: string | undefined;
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

      <H>Forecast (TAF){weather.taf?.station ? ` · ${weather.taf.station}` : ''}</H>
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

function Period({ p, tz, now }: { p: TafPeriod; tz: string | undefined; now: number }) {
  const c = p.conditions;
  const lines = [
    c.wind ? windWords(c.wind) : null,
    c.visibility,
    c.weather?.length ? c.weather.map(weatherWords).join(', ') : null,
    c.clouds?.length ? cloudLines(c.clouds).join(', ') : null,
    c.shear ? `Wind shear ${c.shear}` : null,
  ].filter(Boolean);
  return (
    <View style={styles.period}>
      <View style={styles.periodHead}>
        <Text style={styles.periodTime}>
          {p.kind === 'BECMG' ? 'Becoming ' : ''}
          {clockWords(p.from, tz, now)} – {clockWords(p.to, tz, now)}
        </Text>
        {p.category ? (
          <View style={[styles.catChipSmall, { backgroundColor: CAT_COLORS[p.category] ?? '#64748b' }]}>
            <Text style={styles.catTextSmall}>{p.category}</Text>
          </View>
        ) : null}
      </View>
      {lines.map((l, i) => (
        <Text key={i} style={styles.periodLine}>
          {l}
        </Text>
      ))}
      {p.temporary?.map((t, i) => (
        <Text key={`t-${i}`} style={styles.periodTemp}>
          {t.label} {clockWords(t.from, tz, now)}–{clockWords(t.to, tz, now)}:{' '}
          {[t.conditions.wind ? windWords(t.conditions.wind) : null, t.conditions.visibility, t.conditions.weather?.map(weatherWords).join(', '), t.conditions.clouds?.length ? cloudLines(t.conditions.clouds).join(', ') : null]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      ))}
    </View>
  );
}

function NotamsTab({ result, onRetry }: { result: NotamsResult | null | undefined; onRetry: () => void }) {
  if (result === undefined) return <Loading />;
  if (result === null) return <Unavailable what="NOTAMs" onRetry={onRetry} />;
  if (!result.available) return <Muted>{result.reason || 'NOTAMs are not available for this airport.'}</Muted>;
  const list = result.notams ?? [];
  return (
    <>
      {result.stale && <Note>No signal: showing NOTAMs saved {result.savedAt ? agoWords(result.savedAt) : 'earlier'}.</Note>}
      <H aside={`${list.length}`}>NOTAMs</H>
      {list.length === 0 && <Muted>No current NOTAMs.</Muted>}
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
      <Note>Always check the official FAA NOTAM source before flight.</Note>
    </>
  );
}

function RunwaysTab({ info, winds }: { info: AirportInfo | null | undefined; winds: ReturnType<typeof runwayWinds> }) {
  if (info === undefined) return <Loading />;
  if (!info?.runways?.length) return <Muted>{info === null ? 'Runways are not available offline yet.' : 'No runways on file.'}</Muted>;
  const best = winds[0]?.ident;
  return (
    <>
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
  ident: { fontSize: 28, fontWeight: '800', color: '#fff', letterSpacing: 0.5 },
  catChip: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 3 },
  catText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  closeText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  name: { color: '#fff', fontSize: 15 },
  place: { color: 'rgba(255,255,255,0.8)', fontSize: 13 },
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
  periodHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  periodTime: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  periodLine: { fontSize: 14, color: '#0f172a' },
  periodTemp: { fontSize: 13, color: '#475569', fontStyle: 'italic' },
  catChipSmall: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 },
  catTextSmall: { color: '#fff', fontSize: 12, fontWeight: '700' },
  notam: { paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#eef1f4', gap: 4 },
  notamHead: { fontSize: 13, fontWeight: '700', color: '#475569' },
  notamText: { fontFamily: 'Menlo', fontSize: 13, color: '#0f172a', lineHeight: 19 },
  notamTime: { fontSize: 12, color: '#64748b' },
  runway: { paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#eef1f4' },
  runwayName: { fontSize: 17, fontWeight: '700', color: '#0f172a' },
  runwayLine: { fontSize: 14, color: '#475569', marginTop: 2 },
  disclaimer: { fontSize: 11, color: '#94a3b8', paddingHorizontal: 16, paddingTop: 14 },
});
