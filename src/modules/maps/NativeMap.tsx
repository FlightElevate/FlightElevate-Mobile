import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LogBox, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import {
  Camera,
  Layer,
  LocationManager,
  Map as MapLibreMap,
  NativeUserLocation,
  type CameraRef,
  type GeolocationPosition,
  type LayerProps,
  type MapRef,
} from '@maplibre/maplibre-react-native';
import { useNetInfo } from '@react-native-community/netinfo';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SettingsButton } from '@/modules/ui';
import AirportPanel from './AirportPanel';
import AirportSearch from './AirportSearch';
import AviationLayers from './AviationLayers';
import ChartViewer, { useOpenChart } from './ChartViewer';
import RoutePlanner, { addWaypointFromMap, RouteLayers, useFlightPlan } from './flightplan';
import LiveLayers from './LiveLayers';
import TfrPanel, { type TfrListItem } from './TfrPanel';
import { useAviationData } from './aviationData';
import FiltersPanel from './FiltersPanel';
import { filterForLayer, FILTERABLE_LAYERS, useMapFilters } from './mapFilters';
import { BASEMAP_LAYERS, buildMapStyle, OVERLAY_ANCHOR_ID, regionId, SECTIONAL_SOURCE_ID } from './mapStyle';
import { useInstalledRegions } from './offlineRegions';

// Before any GPS fix: centre of the continental US, zoomed out far enough to see it all.
const START = { center: [-98.5, 39.5] as [number, number], zoom: 3.5 };
// Where the map opens once we know where you are: about 60 nm across, like a sectional view.
/**
 * The first GPS fix. Native getCurrentPosition can wait forever until location updates are
 * running, so listen for the first update too (which starts them) and give up after 20 s.
 */
function firstFix(): Promise<GeolocationPosition | undefined> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (position: GeolocationPosition | undefined) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      LocationManager.removeListener(onUpdate);
      resolve(position);
    };
    const onUpdate = (position: GeolocationPosition) => finish(position);
    const timer = setTimeout(() => finish(undefined), 20000);
    LocationManager.addListener(onUpdate);
    LocationManager.getCurrentPosition().then((p) => p && finish(p), () => {});
  });
}

// MapLibre occasionally logs this while panning when a tile request is cancelled mid-read; the
// tile loads on the next request and the file is fine. Only hides the development banner.
LogBox.ignoreLogs(['Error parsing PMTiles directory']);

const NEAR_ME_ZOOM = 9;
const LAST_POSITION_KEY = 'map.lastPosition.v1';

// Layers a tap can open: airports (and their labels), METAR stations, TFRs.
const AIRPORT_LAYERS = ['fe-airports-major', 'fe-airports-minor', 'fe-airports-major-label', 'fe-airports-minor-label'];
const TAPPABLE = [...AIRPORT_LAYERS, 'fe-metars-circle', 'fe-tfrs-fill'];
const TAP_SLOP = 14;

type Open = { kind: 'airport'; ident: string } | { kind: 'tfr'; list: TfrListItem[]; index: number } | null;

const REGION_BASEMAP_LAYERS = BASEMAP_LAYERS.filter((l) => l.type !== 'background');

/**
 * Show or hide a layer already in the style. Only id/type/visibility are sent: the style keeps
 * each layer's own filter and paint (sending the basemap's filters again crashes MapLibre iOS).
 * Memoised on its primitive props, so a re-render of the map only touches layers that changed.
 */
const VisibilityLayer = memo(function VisibilityLayer({
  id,
  type,
  source,
  visible,
}: {
  id: string;
  type: string;
  source?: string;
  visible: boolean;
}) {
  const props = useMemo(
    () => ({ id, type, ...(source ? { source } : {}), layout: { visibility: visible ? 'visible' : 'none' } }) as LayerProps,
    [id, type, source, visible],
  );
  return <Layer {...props} />;
});

const SectionalLayer = memo(function SectionalLayer({
  id,
  source,
  opacity,
  visible,
}: {
  id: string;
  source: string;
  opacity: number;
  visible: boolean;
}) {
  const layout = useMemo(() => ({ visibility: visible ? ('visible' as const) : ('none' as const) }), [visible]);
  const paint = useMemo(() => ({ 'raster-opacity': opacity, 'raster-fade-duration': 120 }), [opacity]);
  return <Layer id={id} type="raster" source={source} beforeId={OVERLAY_ANCHOR_ID} layout={layout} paint={paint} />;
});

/** The real map (iOS and Android). The web build uses NativeMap.web.tsx instead. */
export default function NativeMap() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { filters, update, reset } = useMapFilters();
  const aviation = useAviationData();
  const installedById = useInstalledRegions();
  const net = useNetInfo();
  const [panelOpen, setPanelOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [searchOpen, setSearchOpen] = useState<[number, number] | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [planning, setPlanning] = useState(false);
  const [route, setRoute] = useFlightPlan();
  const planningRef = useRef(false);
  planningRef.current = planning;
  const routeRef = useRef(route);
  routeRef.current = route;
  const [follow, setFollow] = useState(false);
  const [locating, setLocating] = useState(false);
  const chart = useOpenChart();
  const mapRef = useRef<MapRef>(null);
  const cameraRef = useRef<CameraRef>(null);

  // Open centred on you: the last known position at once (works offline), then the GPS fix.
  // Shows your position dot without following; the GPS button follows track-up.
  // Camera moves sent before the map has loaded are dropped, so wait for it to load.
  const [mapReady, setMapReady] = useState(false);
  const [startCenter, setStartCenter] = useState<{ center: [number, number]; fix: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const saved = await AsyncStorage.getItem(LAST_POSITION_KEY).catch(() => null);
      if (saved && live) {
        try {
          setStartCenter({ center: JSON.parse(saved) as [number, number], fix: false });
        } catch {
          // Ignore a damaged saved position.
        }
      }
      const granted = await LocationManager.requestPermissions().catch(() => false);
      if (!granted || !live) return;
      setLocating(true);
      const position = await firstFix();
      if (!position || !live) return;
      const center: [number, number] = [position.coords.longitude, position.coords.latitude];
      setStartCenter({ center, fix: true });
      void AsyncStorage.setItem(LAST_POSITION_KEY, JSON.stringify(center)).catch(() => {});
    })();
    return () => {
      live = false;
    };
  }, []);

  // Move once per position (saved, then GPS), and never after you start moving the map yourself.
  const centred = useRef<string | null>(null);
  const userMoved = useRef(false);
  useEffect(() => {
    if (!mapReady || !startCenter || userMoved.current) return;
    const key = startCenter.center.join(',');
    if (centred.current === key) return;
    const first = centred.current === null;
    centred.current = key;
    if (first && !startCenter.fix) cameraRef.current?.jumpTo({ center: startCenter.center, zoom: NEAR_ME_ZOOM });
    else cameraRef.current?.easeTo({ center: startCenter.center, zoom: NEAR_ME_ZOOM, duration: 800 });
  }, [mapReady, startCenter]);

  // Tap: the airport, METAR station or TFR under the finger opens its panel.
  const onMapPress = useCallback(async (point: [number, number]) => {
    const [x, y] = point;
    const features =
      (await mapRef.current
        ?.queryRenderedFeatures([[x - TAP_SLOP, y - TAP_SLOP], [x + TAP_SLOP, y + TAP_SLOP]], { layers: TAPPABLE })
        .catch(() => [])) ?? [];
    const props = (f: (typeof features)[number]) => (f.properties ?? {}) as Record<string, unknown>;
    // Native results may not say which layer they came from, so tell them apart by their fields.
    const airport = features.find((f) => typeof props(f).ident === 'string' && typeof props(f).kind === 'string');
    const station = features.find((f) => typeof props(f).cat === 'string' && typeof props(f).id === 'string');
    const tfrs = features.filter((f) => typeof props(f).notam === 'string');
    if (planningRef.current) {
      // Planning: a tapped airport (or METAR station) goes on the end of the route.
      const hit = airport ?? station;
      if (hit && hit.geometry?.type === 'Point') {
        const p = props(hit);
        const [lon, lat] = hit.geometry.coordinates as [number, number];
        const ident = (typeof p.ident === 'string' ? p.ident : p.id) as string;
        setRoute(addWaypointFromMap(routeRef.current, { ident, lon, lat, name: typeof p.name === 'string' ? p.name : undefined, type: 'airport' }));
      }
      return;
    }
    if (airport && typeof props(airport).ident === 'string') {
      setOpen({ kind: 'airport', ident: props(airport).ident as string });
    } else if (station) {
      setOpen({ kind: 'airport', ident: props(station).id as string });
    } else if (tfrs.length) {
      const seen = new Set<string>();
      const list = tfrs
        .map((f) => props(f) as unknown as TfrListItem)
        .filter((t) => (seen.has(t.notam) ? false : (seen.add(t.notam), true)));
      setOpen({ kind: 'tfr', list, index: 0 });
    } else {
      setOpen(null);
    }
  }, [setRoute]);

  const openSearch = useCallback(async () => {
    setPanelOpen(false);
    const center = await mapRef.current?.getCenter().catch(() => null);
    setSearchOpen(center ?? START.center);
  }, []);

  // GPS: first press shows your position and follows it (track up when moving);
  // dragging the map stops following; press again to follow again or to turn it off.
  const onLocate = useCallback(async () => {
    if (locating && follow) {
      setLocating(false);
      setFollow(false);
      return;
    }
    const granted = await LocationManager.requestPermissions();
    if (!granted) return;
    setLocating(true);
    setFollow(true);
  }, [locating, follow]);

  // Zoom buttons: one level per press, around the map centre (or your position while following).
  const zoomBy = useCallback(async (delta: number) => {
    const zoom = await mapRef.current?.getZoom().catch(() => null);
    if (zoom == null) return;
    cameraRef.current?.zoomTo(Math.max(0, Math.min(18, Math.round(zoom) + delta)), { duration: 250 });
  }, []);

  const installed = useMemo(() => Object.values(installedById), [installedById]);
  const mapStyle = useMemo(() => buildMapStyle(installed), [installed]);

  // Offline (or "use downloaded maps only"), draw the downloaded regions instead of R2.
  const offline = net.isInternetReachable === false;
  const useDownloaded = installed.length > 0 && (offline || filters.preferDownloaded);
  const top = insets.top + 8;

  return (
    <View style={styles.fill}>
      <MapLibreMap
        ref={mapRef}
        style={styles.fill}
        onPress={(e) => void onMapPress(e.nativeEvent.point)}
        mapStyle={mapStyle}
        compass
        scaleBar
        onDidFailLoadingMap={() => setFailed(true)}
        onRegionWillChange={(e) => {
          if (e.nativeEvent.userInteraction) userMoved.current = true;
        }}
        onDidFinishLoadingMap={() => {
          setFailed(false);
          setMapReady(true);
        }}
      >
        <Camera
          ref={cameraRef}
          initialViewState={START}
          trackUserLocation={follow ? 'course' : undefined}
          onTrackUserLocationChange={(e) => {
            if (!e.nativeEvent.trackUserLocation) setFollow(false);
          }}
        />
        {locating && <NativeUserLocation mode="course" />}

        {/* Online basemap from R2. Earth stays on so the land never goes blank. */}
        {FILTERABLE_LAYERS.map(({ layer, filter }) => (
          <VisibilityLayer
            key={layer.id}
            id={layer.id}
            type={layer.type}
            source={'source' in layer ? layer.source : undefined}
            visible={filters[filter] && !useDownloaded}
          />
        ))}

        {/* Downloaded regions' basemaps. */}
        {installed.flatMap((region) =>
          region.files.basemap
            ? REGION_BASEMAP_LAYERS.map((layer) => {
                const filter = filterForLayer(layer.id);
                return (
                  <VisibilityLayer
                    key={regionId(layer.id, region.id)}
                    id={regionId(layer.id, region.id)}
                    type={layer.type}
                    source={regionId('world', region.id)}
                    visible={useDownloaded && (filter ? filters[filter] : true)}
                  />
                );
              })
            : [],
        )}

        <SectionalLayer
          id="fe-sectional-raster"
          source={SECTIONAL_SOURCE_ID}
          opacity={filters.sectionalOpacity}
          visible={filters.sectional && !useDownloaded}
        />
        {installed.map((region) =>
          region.files.sectional ? (
            <SectionalLayer
              key={region.id}
              id={regionId('fe-sectional-raster', region.id)}
              source={regionId(SECTIONAL_SOURCE_ID, region.id)}
              opacity={filters.sectionalOpacity}
              visible={filters.sectional && useDownloaded}
            />
          ) : null,
        )}

        {/* Drawn above the basemap and sectional; read from files saved on the phone. */}
        <AviationLayers
          data={aviation.uris}
          airports={filters.airports}
          airspace={filters.airspace}
          sua={filters.sua}
          navaids={filters.navaids}
          airwaysLow={filters.airwaysLow}
          airwaysHigh={filters.airwaysHigh}
          fixes={filters.fixes}
        />

        {/* Live weather and TFRs on top (need signal; METARs/TFRs keep the last copy offline). */}
        <RouteLayers route={route} />
        <LiveLayers metars={filters.metars} tfrs={filters.tfrs} radar={filters.radar} sigwx={filters.sigwx} />
      </MapLibreMap>

      {/* Buttons sit top-right: on iPad the window controls take the top-left corner. */}
      <View style={[styles.topBar, { top }]} pointerEvents="box-none">
        {useDownloaded && (
          <View style={[styles.chip, styles.badge]}>
            <Text style={styles.badgeText}>{offline ? 'Offline · downloaded maps' : 'Downloaded maps'}</Text>
          </View>
        )}
        <Pressable
          onPress={() => {
            setPanelOpen(false);
            setSearchOpen(null);
            setOpen(null);
            setPlanning((p) => !p);
          }}
          style={[styles.chip, planning && styles.chipOn]}
          accessibilityRole="button"
          accessibilityLabel="Flight plan"
        >
          <Text style={[styles.chipText, planning && styles.chipTextOn]}>Plan</Text>
        </Pressable>
        <Pressable onPress={() => void openSearch()} style={styles.chip} accessibilityRole="button" accessibilityLabel="Search airports">
          <Text style={styles.chipText}>Search</Text>
        </Pressable>
        <Pressable
          onPress={() => void onLocate()}
          style={[styles.chip, locating && styles.chipOn]}
          accessibilityRole="button"
          accessibilityLabel={locating ? (follow ? 'Stop showing my position' : 'Follow my position') : 'Show my position'}
        >
          <Text style={[styles.chipText, locating && styles.chipTextOn]}>{locating && !follow ? 'Follow' : 'GPS'}</Text>
        </Pressable>
        <Pressable
          onPress={() => update({ sectional: !filters.sectional })}
          style={[styles.chip, filters.sectional && styles.chipOn]}
          accessibilityRole="switch"
          accessibilityState={{ checked: filters.sectional }}
        >
          <Text style={[styles.chipText, filters.sectional && styles.chipTextOn]}>Sectional</Text>
        </Pressable>
        <Pressable
          onPress={() => {
            setSearchOpen(null);
            setPanelOpen((o) => !o);
          }}
          style={[styles.chip, panelOpen && styles.chipOn]}
          accessibilityRole="button"
          accessibilityLabel="Map layers"
        >
          <Text style={[styles.chipText, panelOpen && styles.chipTextOn]}>Layers</Text>
        </Pressable>
        <View style={styles.chip}>
          <SettingsButton />
        </View>
      </View>

      {panelOpen && (
        <View style={[styles.panelWrap, { top: top + 52 }]} pointerEvents="box-none">
          <FiltersPanel
            aviationStatus={aviation.status}
            hasDownloads={installed.length > 0}
            filters={filters}
            onChange={update}
            onReset={reset}
            onClose={() => setPanelOpen(false)}
            maxHeight={height - top - 52 - insets.bottom - 100}
          />
        </View>
      )}

      {searchOpen && (
        <View style={[styles.panelWrap, { top: top + 52 }]} pointerEvents="box-none">
          <AirportSearch
            near={searchOpen}
            maxHeight={height - top - 52 - insets.bottom - 100}
            onClose={() => setSearchOpen(null)}
            onSelect={(a) => {
              setSearchOpen(null);
              setFollow(false);
              cameraRef.current?.flyTo({ center: [a.lon, a.lat], zoom: 10, duration: 1200 });
              setOpen({ kind: 'airport', ident: a.ident });
            }}
          />
        </View>
      )}

      {planning && !open && (
        <View style={[styles.sheetWrap, { top: top + 52, bottom: insets.bottom + 8 }]} pointerEvents="box-none">
          <RoutePlanner
            route={route}
            onChange={setRoute}
            onClose={() => setPlanning(false)}
            near={startCenter?.center ?? START.center}
            onFocus={([w, s, e, n]) => cameraRef.current?.fitBounds([w, s, e, n], { padding: { top: 120, bottom: 60, left: 60, right: width >= 900 ? 480 : 60 }, duration: 800 })}
          />
        </View>
      )}
      {open?.kind === 'airport' && (
        <View style={[styles.sheetWrap, { top: top + 52, bottom: insets.bottom + 8 }]} pointerEvents="box-none">
          <AirportPanel ident={open.ident} onClose={() => setOpen(null)} />
        </View>
      )}
      {open?.kind === 'tfr' && (
        <View style={[styles.sheetWrap, { top: top + 52, bottom: insets.bottom + 8 }]} pointerEvents="box-none">
          <TfrPanel
            list={open.list}
            index={open.index}
            onSelect={(index) => setOpen({ ...open, index })}
            onClose={() => setOpen(null)}
          />
        </View>
      )}

      {chart && (
        // Page-shaped on the left (the airport screen stays open on the right); full width on phones.
        <View
          style={[
            styles.chartWrap,
            { top: top + 52, bottom: insets.bottom + 8, width: width >= 900 ? Math.min(width - 470, (height - top - 60) * 0.75) : width - 24 },
          ]}
        >
          <ChartViewer chart={chart} />
        </View>
      )}

      {/* Zoom: bottom-left, clear of the panels on the right. */}
      <View style={[styles.zoom, { bottom: insets.bottom + 44 }]}>
        <Pressable onPress={() => void zoomBy(1)} style={styles.zoomButton} accessibilityRole="button" accessibilityLabel="Zoom in" hitSlop={4}>
          <Text style={styles.zoomText}>+</Text>
        </Pressable>
        <View style={styles.zoomDivider} />
        <Pressable onPress={() => void zoomBy(-1)} style={styles.zoomButton} accessibilityRole="button" accessibilityLabel="Zoom out" hitSlop={4}>
          <Text style={styles.zoomText}>−</Text>
        </Pressable>
      </View>

      {failed && !offline && (
        <View style={[styles.error, { bottom: insets.bottom + 16 }]}>
          <Text style={styles.errorText}>The map could not load. Check your connection and try again.</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  topBar: {
    position: 'absolute',
    right: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  panelWrap: { position: 'absolute', right: 12, left: 12, alignItems: 'flex-end' },
  // Docked on the right like the website's airport page; full width on phones.
  sheetWrap: { position: 'absolute', right: 12, left: 12, alignItems: 'flex-end' },
  chip: {
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 8,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  chipOn: { backgroundColor: '#208AEF' },
  chipText: { fontSize: 15, fontWeight: '600', color: '#1a1f26' },
  chipTextOn: { color: '#fff' },
  badge: { backgroundColor: '#1a1f26' },
  badgeText: { fontSize: 13, fontWeight: '600', color: '#fff' },
  chartWrap: { position: 'absolute', left: 12 },
  zoom: {
    position: 'absolute',
    left: 12,
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderRadius: 12,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  zoomButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  zoomText: { fontSize: 26, fontWeight: '500', color: '#1a1f26', lineHeight: 30 },
  zoomDivider: { height: StyleSheet.hairlineWidth, backgroundColor: '#d0d5dc', marginHorizontal: 8 },
  error: {
    position: 'absolute',
    left: 16,
    right: 16,
    backgroundColor: 'rgba(26,31,38,0.9)',
    borderRadius: 12,
    padding: 12,
  },
  errorText: { color: '#fff', fontSize: 14, textAlign: 'center' },
});
