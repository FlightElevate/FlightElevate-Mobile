import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert, Linking, LogBox, PanResponder, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SymbolView, type SFSymbol } from 'expo-symbols';

import { useOnline } from '@/modules/core/useOnline';
import { SettingsButton } from '@/modules/ui';
import AirportPanel, { type AirportTarget } from './AirportPanel';
import MapInset from './MapInset';
import RadarTimeline from './RadarTimeline';
import { loadAirportIndex } from './aviation/airportSearch';
import AirportSearch from './AirportSearch';
import AviationLayers from './AviationLayers';
import ChartViewer, { useOpenChart } from './ChartViewer';
import RoutePlanner, { RouteLayers, useFlightPlan, useProcedureSync } from './flightplan';
import { routeBounds, withWaypoints, type Waypoint, type WaypointType } from './flightplan/flightPlan';
import { nmPerPoint, placeFromMap } from './flightplan/mapEdit';
import { usePlanModel } from './flightplan/planModel';
import TodArcLayer from './flightplan/TodArcLayer';
import { hasCountry } from './countries';
import CompassButton, { type CompassHandle } from './CompassButton';
import RouteDrawer from './flightplan/RouteDrawer';
import ChartSwitch from './ChartSwitch';
import RouteStrip, { type DrawerTab } from './flightplan/RouteStrip';
import LiveLayers from './LiveLayers';
import TfrPanel, { type TfrListItem } from './TfrPanel';
import { useAviationData } from './aviationData';
import FiltersPanel from './FiltersPanel';
import { drawnFilters, filterForLayer, FILTERABLE_LAYERS, useMapFilters } from './mapFilters';
import { BASEMAP_LAYERS, buildMapStyle, IFR_HIGH_SOURCE_ID, IFR_LOW_SOURCE_ID, OVERLAY_ANCHOR_ID, regionId, SECTIONAL_SOURCE_ID } from './mapStyle';
import { useInstalledRegions } from './offlineRegions';

// Before any GPS fix: centre of the continental US, zoomed out far enough to see it all.
const START = { center: [-98.5, 39.5] as [number, number], zoom: 3.5 };
// Where the map opens once we know where you are: about 60 nm across, like a sectional view.
/**
 * The first GPS fix. Native getCurrentPosition can wait forever until location updates are
 * running, so listen for the first update too (which starts them) and give up after 20 s.
 */
function firstFix(timeoutMs = 20000): Promise<GeolocationPosition | undefined> {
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
    const timer = setTimeout(() => finish(undefined), timeoutMs);
    LocationManager.addListener(onUpdate);
    LocationManager.getCurrentPosition().then((p) => p && finish(p), () => {});
  });
}

// MapLibre occasionally logs this while panning when a tile request is cancelled mid-read; the
// tile loads on the next request and the file is fine. Only hides the development banner.
LogBox.ignoreLogs(['Error parsing PMTiles directory']);

const NEAR_ME_ZOOM = 9;
/** MapLibre keeps the zoom when following starts at or above about 10.5. */
const FOLLOW_START_ZOOM = 10.6;
const LAST_POSITION_KEY = 'map.lastPosition.v1';

// Layers a tap can open: airports (and their labels), METAR stations, TFRs.
const AIRPORT_LAYERS = ['fe-airports-major', 'fe-airports-minor', 'fe-airports-major-label', 'fe-airports-minor-label'];
/** Route strip height (two rows) and the bottom panel height, landscape iPad. */
const DRAWER_H = (screenH: number) => Math.round(Math.min(320, Math.max(220, screenH * 0.3)));
/** Width of the tool rail on the left edge. */
const RAIL_W = 52;
/** Show the small map inset when panels leave less than this share of the screen as map. */
const INSET_BELOW = 0.35;
type SidePanel = 'airport' | 'tfr' | 'planner' | null;
/** Airport sheet heights (portrait / phone): header only, half, nearly full. Remembered between airports. */
type SheetStop = 'peek' | 'half' | 'full';
const SHEET_ORDER: SheetStop[] = ['peek', 'half', 'full'];
let lastSheetStop: SheetStop = 'half';
/** Route strip height: phones put the buttons on their own row. */
const stripHeight = (screenW: number) => (screenW < 600 ? 150 : 104);
const NAVAID_LAYERS = ['fe-navaids-point', 'fe-navaids-label'];
const FIX_LAYERS = ['fe-fixes-point', 'fe-fixes-label'];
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
  const { width: winW, height } = useWindowDimensions();
  // Room for the floating panels: the window less the side safe areas. On the iPhone Duo (and in
  // landscape) iOS puts the tab bar down the right side and reports it as a right inset; the map
  // itself still runs under it, the panels and buttons stop at its edge.
  const width = winW - insets.left - insets.right;
  const { filters: picked, update, reset } = useMapFilters();
  const filters = useMemo(() => drawnFilters(picked), [picked]);
  const usData = hasCountry('US');
  const aviation = useAviationData();
  const installedById = useInstalledRegions();
  const online = useOnline();
  const [panelOpen, setPanelOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [searchOpen, setSearchOpen] = useState<[number, number] | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [planning, setPlanning] = useState(false);
  const [route, setRoute] = useFlightPlan();
  // SIDs / STARs of the departure and destination: loaded and joined into the route.
  useProcedureSync(route);
  const planningRef = useRef(false);
  planningRef.current = planning;
  const routeRef = useRef(route);
  routeRef.current = route;
  // Landscape iPad: the route strip on top, profile / nav log below, the full planner on demand.
  // Landscape split layout: decided on the whole window, so the tab bar column doesn't change it.
  const wide = winW >= 900 && winW > height;
  const [selected, setSelected] = useState<number | null>(null);
  const selectedRef = useRef<number | null>(null);
  selectedRef.current = selected;
  const [drawer, setDrawer] = useState<DrawerTab>('profile');
  const [editOpen, setEditOpen] = useState(false);
  const model = usePlanModel(route, { active: planning, terrain: drawer === 'profile' });
  const [follow, setFollow] = useState(false);
  /** The GPS button was pressed and the map is on its way to you. */
  const [seeking, setSeeking] = useState(false);
  // Following your position: map held north up, or turned with your track (the default).
  const [northUp, setNorthUp] = useState(false);
  const compassRef = useRef<CompassHandle>(null);
  const [locating, setLocating] = useState(false);
  const chart = useOpenChart();
  const mapRef = useRef<MapRef>(null);
  const cameraRef = useRef<CameraRef>(null);
  // Slides the map so a just-opened airport sits in view above the sheet (set after the layout below).
  const revealRef = useRef<(at: [number, number] | null) => void>(() => {});

  // Open centred on you: the last known position at once (works offline), then the GPS fix.
  // Shows your position dot without following; the GPS button follows track-up.
  // Camera moves sent before the map has loaded are dropped, so wait for it to load.
  const [mapReady, setMapReady] = useState(false);
  const [startCenter, setStartCenter] = useState<{ center: [number, number]; fix: boolean } | null>(null);
  /** The latest GPS fix and when it was taken (for Direct to). */
  const lastFix = useRef<{ center: [number, number]; at: number; altFt?: number | null } | null>(null);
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
      lastFix.current = { center, at: Date.now() };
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

  // Nearest airport to a tapped point, within about 24 screen points (larger fields only when
  // zoomed out, where small ones aren't drawn).
  const airportNear = useCallback(async ([lon, lat]: [number, number]) => {
    const zoom = (await mapRef.current?.getZoom().catch(() => null)) ?? 8;
    const list = await loadAirportIndex().catch(() => null);
    if (!list?.length) return null;
    const maxNm = nmPerPoint(zoom, lat) * 24;
    const k = Math.cos((lat * Math.PI) / 180);
    let best: (typeof list)[number] | null = null;
    let bestNm = Infinity;
    for (const a of list) {
      if (zoom < 8 && a.kind !== 'L' && a.kind !== 'M') continue;
      const dLat = (a.lat - lat) * 60;
      if (Math.abs(dLat) > maxNm) continue;
      const nm = Math.hypot((a.lon - lon) * 60 * k, dLat);
      if (nm < bestNm && nm <= maxNm) {
        best = a;
        bestNm = nm;
      }
    }
    return best;
  }, []);

  // Planning: tapped airports, navaids and fixes go into the route (see placeFromMap). Each group
  // is queried on its own so we know what was tapped.
  const placeTapped = useCallback(async (x: number, y: number): Promise<boolean> => {
    const box: [[number, number], [number, number]] = [[x - TAP_SLOP, y - TAP_SLOP], [x + TAP_SLOP, y + TAP_SLOP]];
    const query = (layers: string[]) => mapRef.current?.queryRenderedFeatures(box, { layers }).catch(() => []) ?? Promise.resolve([]);
    const groups: [WaypointType, string[]][] = [
      ['airport', AIRPORT_LAYERS],
      ['navaid', NAVAID_LAYERS],
      ['fix', FIX_LAYERS],
    ];
    for (const [type, layers] of groups) {
      const hits = (await query(layers)) ?? [];
      const hit = hits.find((f) => f.geometry?.type === 'Point' && typeof (f.properties as Record<string, unknown> | null)?.ident === 'string');
      if (!hit || hit.geometry?.type !== 'Point') continue;
      const p = (hit.properties ?? {}) as Record<string, unknown>;
      const [lon, lat] = hit.geometry.coordinates as [number, number];
      const zoom = (await mapRef.current?.getZoom().catch(() => null)) ?? 8;
      const placed = placeFromMap(
        routeRef.current,
        {
          ident: p.ident as string,
          lon,
          lat,
          name: typeof p.name === 'string' ? p.name : undefined,
          kind: typeof p.kind === 'string' ? p.kind : typeof p.type === 'string' ? p.type : undefined,
          elevation: typeof p.elevation === 'number' ? p.elevation : null,
          type,
        },
        { after: selectedRef.current, legSlopNm: nmPerPoint(zoom, lat) * 28 },
      );
      if (placed.existing) setSelected(placed.index);
      else {
        setRoute(placed.plan);
        if (selectedRef.current != null) setSelected(placed.index);
      }
      return true;
    }
    return false;
  }, [setRoute]);

  // Tap: the airport, METAR station or TFR under the finger opens its panel.
  const onMapPress = useCallback(async (point: [number, number], lngLat?: [number, number]) => {
    const [x, y] = point;
    if (planningRef.current) {
      if (await placeTapped(x, y)) return;
      // Nothing drawn there (e.g. an airport printed on the sectional): the nearest airport.
      const near = lngLat ? await airportNear(lngLat) : null;
      if (near) {
        const placed = placeFromMap(
          routeRef.current,
          { ident: near.ident, name: near.name, lon: near.lon, lat: near.lat, elevation: near.elevation, type: 'airport' },
          { after: selectedRef.current, legSlopNm: nmPerPoint((await mapRef.current?.getZoom().catch(() => null)) ?? 8, near.lat) * 28 },
        );
        if (placed.existing) setSelected(placed.index);
        else {
          setRoute(placed.plan);
          if (selectedRef.current != null) setSelected(placed.index);
        }
      }
      return;
    }
    const features =
      (await mapRef.current
        ?.queryRenderedFeatures([[x - TAP_SLOP, y - TAP_SLOP], [x + TAP_SLOP, y + TAP_SLOP]], { layers: TAPPABLE })
        .catch(() => [])) ?? [];
    const props = (f: (typeof features)[number]) => (f.properties ?? {}) as Record<string, unknown>;
    // Native results may not say which layer they came from, so tell them apart by their fields.
    const airport = features.find((f) => typeof props(f).ident === 'string' && typeof props(f).kind === 'string');
    const station = features.find((f) => typeof props(f).cat === 'string' && typeof props(f).id === 'string');
    const tfrs = features.filter((f) => typeof props(f).notam === 'string');
    const pointOf = (f: (typeof features)[number]) => (f.geometry?.type === 'Point' ? (f.geometry.coordinates as [number, number]) : null);
    if (airport && typeof props(airport).ident === 'string') {
      setOpen({ kind: 'airport', ident: props(airport).ident as string });
      revealRef.current?.(pointOf(airport));
    } else if (station) {
      setOpen({ kind: 'airport', ident: props(station).id as string });
      revealRef.current?.(pointOf(station));
    } else if (tfrs.length) {
      const seen = new Set<string>();
      const list = tfrs
        .map((f) => props(f) as unknown as TfrListItem)
        .filter((t) => (seen.has(t.notam) ? false : (seen.add(t.notam), true)));
      setOpen({ kind: 'tfr', list, index: 0 });
    } else {
      // Like the website: a tap on an airport printed on the sectional (or a small field not
      // drawn at this zoom) opens the nearest airport.
      const near = lngLat ? await airportNear(lngLat) : null;
      setOpen(near ? { kind: 'airport', ident: near.ident } : null);
      if (near) revealRef.current?.([near.lon, near.lat]);
    }
  }, [placeTapped, airportNear, setRoute]);

  const openSearch = useCallback(async () => {
    setPanelOpen(false);
    const center = await mapRef.current?.getCenter().catch(() => null);
    setSearchOpen(center ?? START.center);
  }, []);

  // GPS button: centres the map on you and keeps it there (track up when moving). Dragging the map
  // stops following; press again to come back. It never turns the position dot off.
  const onLocate = useCallback(async () => {
    const granted = await LocationManager.requestPermissions().catch(() => false);
    if (!granted) {
      Alert.alert('Location is off', 'Allow location for FlightElevate in Settings to centre the map on you.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Open Settings', onPress: () => void Linking.openSettings() },
      ]);
      return;
    }
    userMoved.current = true; // The opening move to your position must not override this one.
    setLocating(true);
    // Your zoom is kept; only a far-out view comes in, close enough to be useful.
    const now = (await mapRef.current?.getZoom().catch(() => null)) ?? NEAR_ME_ZOOM;
    const zoom = now < 7 ? NEAR_ME_ZOOM : now;
    if (follow) {
      // Already centred: only a far-out view changes.
      if (zoom !== now) cameraRef.current?.zoomTo(zoom, { duration: 500 });
      return;
    }
    setSeeking(true);
    const p = await firstFix(8000);
    if (p) lastFix.current = { center: [p.coords.longitude, p.coords.latitude], at: Date.now() };
    const fix = lastFix.current;
    if (!fix || Date.now() - fix.at > 60000) {
      setSeeking(false);
      Alert.alert('No GPS position yet', 'The GPS has no fix. Try again in a moment, with a clear view of the sky.');
      return;
    }
    // Starting to follow from below this zoom makes MapLibre jump to street level. So arrive on
    // your position at that zoom, start following there, then go to the zoom wanted.
    const start = Math.max(zoom, FOLLOW_START_ZOOM);
    cameraRef.current?.easeTo({ center: fix.center, zoom: start, duration: 500 });
    setTimeout(() => {
      setFollow(true);
      setSeeking(false);
      if (start !== zoom) setTimeout(() => cameraRef.current?.zoomTo(zoom, { duration: 400 }), 400);
    }, 600);
  }, [follow]);

  // Zoom buttons: one level per press, around the map centre (or your position while following).
  const zoomBy = useCallback(async (delta: number) => {
    const zoom = await mapRef.current?.getZoom().catch(() => null);
    if (zoom == null) return;
    cameraRef.current?.zoomTo(Math.max(0, Math.min(18, Math.round(zoom) + delta)), { duration: 250 });
  }, []);

  // Compass (as the website's): turn the map back to north up, or flatten it when it is already
  // north up but tilted. While following your position it switches track up / north up.
  const onCompass = useCallback(() => {
    if (follow) {
      const next = !northUp;
      setNorthUp(next);
      const view = compassRef.current?.get();
      if (next && view) {
        // Plain following keeps the map's last rotation: turn it to north, then keep following
        // (the camera move can end tracking, so it is switched back on after the turn).
        setTimeout(() => {
          cameraRef.current?.easeTo({ center: view.center, bearing: 0, duration: 400 });
          setTimeout(() => setFollow(true), 500);
        }, 50);
      }
      return;
    }
    const view = compassRef.current?.get();
    if (!view) return;
    const bearing = ((((view.bearing % 360) + 540) % 360) - 180);
    if (Math.abs(bearing) > 0.5) cameraRef.current?.easeTo({ center: view.center, bearing: 0, duration: 600 });
    else if (view.pitch > 0.5) cameraRef.current?.easeTo({ center: view.center, pitch: 0, duration: 600 });
  }, [follow, northUp]);

  const top = insets.top + 8;
  // Screens whose camera and clock sit in a pill at the top right (the folded iPhone Duo) report
  // almost no top inset: keep the top bar clear of that corner.
  const cameraReserve = !wide && insets.top < 40 ? 84 : 0;
  // Fit the route between the panels that cover the map.
  const fitRoute = useCallback(
    (b: [number, number, number, number] | null) => {
      if (!b) return;
      const [w, so, e, n] = b;
      const padding = wide
        ? { top: top + 52 + stripHeight(width) + 30, bottom: insets.bottom + (drawer ? DRAWER_H(height) + 40 : 60), left: 70, right: editOpen ? 480 : 70 }
        : { top: 120, bottom: 60, left: 60, right: width >= 900 ? 480 : 60 };
      cameraRef.current?.fitBounds([w, so, e, n], { padding, duration: 800 });
    },
    [wide, top, insets.bottom, drawer, height, editOpen, width],
  );
  const closePlanning = useCallback(() => {
    setPlanning(false);
    setSelected(null);
    setEditOpen(false);
  }, []);

  // ---- Layout: what covers the map, and when the small map inset takes over ----
  const [chartSwapped, setChartSwapped] = useState(false);
  const [chartAt, setChartAt] = useState<[number, number] | null>(null);
  const [radarAgo, setRadarAgo] = useState(0);
  useEffect(() => {
    setChartSwapped(false);
    if (!chart) return undefined;
    // Charts are titled "<airport> <name>"; frame the inset on that airport.
    let live = true;
    const first = chart.name.split(' ')[0]?.toUpperCase() ?? '';
    const ident = /^[A-Z0-9]{3,4}$/.test(first) ? first : open?.kind === 'airport' ? open.ident.toUpperCase() : '';
    setChartAt(null);
    if (ident) {
      loadAirportIndex()
        .then((list) => {
          const a = list.find((x) => x.id === ident || x.id === `K${ident}`);
          if (live && a) setChartAt([a.lon, a.lat]);
        })
        .catch(() => {});
    }
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chart?.url]);

  const phone = width < 600;
  const [sheetStop, setSheetStopState] = useState<SheetStop>(lastSheetStop);
  const setSheetStop = useCallback((st: SheetStop) => {
    lastSheetStop = st;
    setSheetStopState(st);
  }, []);
  const [sheetDy, setSheetDy] = useState(0);
  const sheetHeights = useMemo(
    () => ({
      peek: phone ? 196 : 240,
      half: Math.round(height * 0.48),
      full: Math.round(height - (insets.bottom + 8) - (insets.top + 64)),
    }),
    [phone, height, insets.top, insets.bottom],
  );
  const sheetPan = useMemo(() => {
    // Settle at a stop: a flick picks the next one up or down, otherwise the nearest to where it was let go.
    const settle = (dy: number, vy: number) => {
      setSheetDy(0);
      setSheetStopState((cur) => {
        const h = sheetHeights[cur] - dy;
        let i = SHEET_ORDER.reduce((best, st, k) => (Math.abs(sheetHeights[st] - h) < Math.abs(sheetHeights[SHEET_ORDER[best]] - h) ? k : best), 0);
        const from = SHEET_ORDER.indexOf(cur);
        if (vy < -0.6) i = Math.max(i, Math.min(2, from + 1));
        else if (vy > 0.6) i = Math.min(i, Math.max(0, from - 1));
        lastSheetStop = SHEET_ORDER[i];
        return SHEET_ORDER[i];
      });
    };
    return PanResponder.create({
      // Only vertical drags take over, so taps on the header's buttons still work.
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      // Claim it in the capture phase too, so a drag that starts on a header button still moves the sheet.
      onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dy) > 8 && Math.abs(g.dy) > Math.abs(g.dx) * 1.5,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => setSheetDy(g.dy),
      onPanResponderRelease: (_, g) => settle(g.dy, g.vy),
      // A drag interrupted by the system ends where it was, not back at the start.
      onPanResponderTerminate: (_, g) => settle(g.dy, g.vy),
    });
  }, [sheetHeights]);

  const layout = useMemo(() => {
    const bottom = insets.bottom + 8;
    const stripH = planning ? stripHeight(width) : 0;
    const side: SidePanel = open?.kind === 'airport' ? 'airport' : open?.kind === 'tfr' ? 'tfr' : planning && editOpen ? 'planner' : null;
    const panelW = Math.min(420, width - 24);
    if (wide) {
      const chartW = Math.min(width * 0.45, (height - top - 60) * 0.78);
      const colW = chart ? chartW : side ? panelW : 0;
      const mapRight = colW ? colW + 24 : 12;
      const drawerH = planning && drawer ? DRAWER_H(height) : 0;
      const col = { position: 'absolute' as const, top: top + 52, bottom, right: 12, width: colW };
      const visible = ((width - mapRight - 12) / width) * ((height - (top + 52 + stripH) - drawerH - bottom) / height);
      return {
        bottom,
        mapLeft: 12,
        mapRight,
        railTop: top + 52 + (planning ? stripH + 8 : 0),
        drawerH,
        radarBottom: bottom + (drawerH ? drawerH + 8 : 0),
        panel: chart ? null : side,
        panelStyle: col,
        chartStyle: col,
        // In landscape the map is always beside the panels, so no inset (it would cover the chart).
        inset: false && visible < INSET_BELOW,
      };
    }
    // Portrait iPad and phones.
    const chartFull = !!chart && !chartSwapped;
    const sheetH =
      side === 'planner'
        ? height - (top + 52 + stripH + 8) - bottom
        : side === 'airport'
          ? Math.max(120, Math.min(sheetHeights.full, sheetHeights[sheetStop] - sheetDy))
          : side
            ? sheetHeights.half
            : 0;
    const drawerH = planning && drawer && !side ? Math.round(Math.min(300, height * 0.26)) : 0;
    const coverW = side ? panelW / width : 0;
    const coverH = (top + 52 + stripH + drawerH + (side ? sheetH : 0) + bottom) / height;
    const visible = chartFull ? 0 : side ? Math.max(1 - coverW, 1 - coverH) * (1 - (top + 52 + stripH) / height) : 1 - coverH;
    return {
      bottom,
      mapLeft: 12,
      mapRight: 12,
      railTop: top + 52 + (planning ? stripH + 8 : 0),
      drawerH,
      radarBottom: bottom + (drawerH ? drawerH + 8 : 0) + (side && width - panelW < 200 ? sheetH + 8 : 0),
      panel: chartFull ? null : side,
      // Pinned by top and bottom (the planner form stretches; a fixed height let it ride up over the strip).
      panelStyle: { position: 'absolute' as const, right: 12, bottom, width: panelW, top: height - bottom - sheetH },
      chartStyle: chartFull
        ? { position: 'absolute' as const, top: insets.top, bottom, left: 0, right: 0 }
        : { position: 'absolute' as const, left: 12, bottom: bottom + 8, width: 200, height: 260 }, // bottom-left: the airport sheet is bottom-right
      // Only when the map is really hidden: a chart full screen, or the planner form filling a
      // phone. Not for the airport page or a TFR: the map stays visible above those sheets.
      // A side panel with a usable strip of map beside it (folded iPhone Duo, landscape phone): the
      // map is in view already, so no inset there either.
      inset: (chartFull || (side === 'planner' && width - panelW < 220)) && visible < INSET_BELOW,
    };
  }, [wide, width, height, top, insets.top, insets.bottom, planning, drawer, editOpen, open, chart, chartSwapped, sheetHeights, sheetStop, sheetDy]);

  revealRef.current = (at) => {
    if (!at || wide) return; // Landscape: the airport page is a side column; the map is beside it.
    const sheet = sheetHeights[lastSheetStop];
    setFollow(false);
    cameraRef.current?.easeTo({ center: at, padding: { top: top + 52, bottom: sheet + insets.bottom + 8, left: 0, right: 0 }, duration: 500 });
  };

  const togglePlanning = useCallback(() => {
    setPanelOpen(false);
    setSearchOpen(null);
    setOpen(null);
    if (planningRef.current) closePlanning();
    else setPlanning(true);
  }, [closePlanning]);

  // Airport page actions: Direct to (from your position) and Add to route (into the nearest leg).
  const airportActions = useMemo(
    () => ({
      // Direct to: a new route from where you are now to the airport. Asks the GPS for a fresh
      // fix (8 s), else uses the last one if it is under 15 minutes old; with no position the
      // plan is left as it is and you are told why.
      onDirectTo: async (a: AirportTarget) => {
        const dest: Waypoint = { type: 'airport', ident: a.ident, name: a.name, lon: a.lon, lat: a.lat, elevation: a.elevation };
        let here: [number, number] | null = null;
        let note = '';
        // A fix from the last minute is current enough: no wait.
        const fresh = lastFix.current && Date.now() - lastFix.current.at < 60000 ? lastFix.current.center : null;
        if (fresh) here = fresh;
        const granted = fresh ? true : await LocationManager.requestPermissions().catch(() => false);
        if (!here && granted) {
          setLocating(true);
          const p = await firstFix(8000);
          if (p) {
            here = [p.coords.longitude, p.coords.latitude];
            const alt = p.coords.altitude;
            lastFix.current = { center: here, at: Date.now(), altFt: alt != null && Number.isFinite(alt) ? Math.round(alt * 3.28084) : null };
            void AsyncStorage.setItem(LAST_POSITION_KEY, JSON.stringify(here)).catch(() => {});
          }
        }
        const recent = lastFix.current;
        if (!here && recent && Date.now() - recent.at < 15 * 60000) {
          here = recent.center;
          note = ` (position from ${Math.max(1, Math.round((Date.now() - recent.at) / 60000))} min ago)`;
        }
        if (!here) {
          Alert.alert(
            'No GPS position',
            granted
              ? `Direct to ${a.ident} needs your position, and the GPS has no fix yet. Try again in a moment, or set From and To in the planner.`
              : `Direct to ${a.ident} needs your position. Allow location for FlightElevate in Settings, or set From and To in the planner.`,
          );
          return;
        }
        // In flight the profile starts at the GPS altitude (as the "field elevation" of this point).
        const altFt = lastFix.current?.altFt;
        const from: Waypoint = { type: 'user', ident: 'GPS', name: `Present position${note}`, lon: here[0], lat: here[1], elevation: altFt != null && altFt > 500 ? altFt : null };
        const next = withWaypoints({ ...routeRef.current, departureRunway: null, arrivalRunway: null, approach: null }, [from, dest]);
        setRoute({ ...next, activeLeg: 0 });
        setOpen(null);
        setPlanning(true);
        fitRoute(routeBounds([from, dest]));
      },
      onAddToRoute: (a: AirportTarget) => {
        const placed = placeFromMap(
          routeRef.current,
          { ident: a.ident, name: a.name, lon: a.lon, lat: a.lat, elevation: a.elevation, type: 'airport' },
          { after: selectedRef.current, legSlopNm: 15 },
        );
        if (placed.existing) setSelected(placed.index);
        else setRoute(placed.plan);
        setPlanning(true);
      },
    }),
    [setRoute, fitRoute],
  );

  const installed = useMemo(() => Object.values(installedById), [installedById]);
  const mapStyle = useMemo(() => buildMapStyle(installed), [installed]);

  // Offline (or "use downloaded maps only"), draw the downloaded regions instead of R2.
  const offline = !online;
  const useDownloaded = installed.length > 0 && (offline || filters.preferDownloaded);
  // Offline: just says so. Online it is the "Use downloaded maps only" setting, and a tap turns it
  // off (with it on, charts show only inside downloaded regions, which is easy to forget).
  const downloadedBadge = offline ? (
    <View style={[styles.chip, styles.badge]}>
      <Text style={styles.badgeText}>Offline · downloaded maps</Text>
    </View>
  ) : (
    <Pressable
      onPress={() => update({ preferDownloaded: false })}
      style={[styles.chip, styles.badge]}
      accessibilityRole="button"
      accessibilityLabel="Downloaded maps only. Tap to use online charts"
      hitSlop={6}
    >
      <Text style={styles.badgeText}>Downloaded maps only  ✕</Text>
    </Pressable>
  );
  // An FAA IFR enroute chart (R2) is on the map: IFR Low / High picked and online.
  const ifrKind = filters.chart === 'ifr_low' ? 'ifr-low' : filters.chart === 'ifr_high' ? 'ifr-high' : null;
  // Online the R2 chart; on downloaded maps only where a region has that IFR add-on saved.
  const ifrChartShown = !!ifrKind && (!useDownloaded || installed.some((r) => r.files[ifrKind]));

  return (
    <View style={styles.fill}>
      <MapLibreMap
        ref={mapRef}
        style={styles.fill}
        onPress={(e) => void onMapPress(e.nativeEvent.point, e.nativeEvent.lngLat as [number, number])}
        mapStyle={mapStyle}
        // Our own compass is at the top right (the built-in one sat under the settings button).
        compass={false}
        scaleBar
        // Bottom left above the logo, over the radar bar or plan panel when one is open: at the top
        // (the default) it sat under the Plan and search buttons.
        scaleBarPosition={{ bottom: 36 + (layout.drawerH ? layout.drawerH + 8 : 0) + (filters.radar ? 72 : 0), left: layout.drawerH || filters.radar ? layout.mapLeft + RAIL_W + 10 : 12 }}
        onDidFailLoadingMap={() => setFailed(true)}
        onRegionWillChange={(e) => {
          if (e.nativeEvent.userInteraction) userMoved.current = true;
        }}
        onRegionIsChanging={(e) => compassRef.current?.set(e.nativeEvent.center as [number, number], e.nativeEvent.bearing, e.nativeEvent.pitch)}
        onRegionDidChange={(e) => compassRef.current?.set(e.nativeEvent.center as [number, number], e.nativeEvent.bearing, e.nativeEvent.pitch)}
        onDidFinishLoadingMap={() => {
          setFailed(false);
          setMapReady(true);
        }}
      >
        <Camera
          ref={cameraRef}
          initialViewState={START}
          trackUserLocation={follow ? (northUp ? 'default' : 'course') : undefined}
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

        {/* FAA IFR enroute charts for IFR Low / IFR High: online from R2, offline from each region's IFR add-on. */}
        <SectionalLayer id="fe-ifr-low-raster" source={IFR_LOW_SOURCE_ID} opacity={filters.sectionalOpacity} visible={filters.chart === 'ifr_low' && !useDownloaded} />
        <SectionalLayer id="fe-ifr-high-raster" source={IFR_HIGH_SOURCE_ID} opacity={filters.sectionalOpacity} visible={filters.chart === 'ifr_high' && !useDownloaded} />

        {installed.flatMap((region) =>
          (['ifr-low', 'ifr-high'] as const).map((kind) =>
            region.files[kind] ? (
              <SectionalLayer
                key={`${kind}-${region.id}`}
                id={regionId(`fe-${kind}-raster`, region.id)}
                source={regionId(kind === 'ifr-low' ? IFR_LOW_SOURCE_ID : IFR_HIGH_SOURCE_ID, region.id)}
                opacity={filters.sectionalOpacity}
                visible={useDownloaded && ifrKind === kind}
              />
            ) : null,
          ),
        )}

        {/* Drawn above the basemap and sectional; read from files saved on the phone. */}
        <AviationLayers
          data={aviation.uris}
          airports={filters.airports}
          airspace={filters.airspace}
          sua={filters.sua}
          navaids={filters.navaids || planning}
          // The FAA IFR chart already draws airways and fixes: the app's own lines would double them.
          // Offline (no IFR chart in downloaded regions) they stay, so IFR still shows the airways.
          airwaysLow={filters.airwaysLow && !ifrChartShown}
          airwaysHigh={filters.airwaysHigh && !ifrChartShown}
          fixes={usData && ((filters.fixes && !ifrChartShown) || planning)}
        />

        {/* The planned route is always mounted; live weather and TFRs (added whenever their data
            comes in) are inserted under it, so the route's line, SID / STAR points and limits stay on top. */}
        <RouteLayers route={route} />
        {/* Green arc (Garmin's "banana"): planned top of descent, or live while flying. */}
        <TodArcLayer waypoints={route.waypoints} profile={model.profile} arrElevFt={model.elev.arr} descentFpm={model.perf.descentFpm} live={locating} />
        <LiveLayers metars={filters.metars} tfrs={filters.tfrs} radar={filters.radar} sigwx={filters.sigwx} radarMinutesAgo={radarAgo} radarPreload={filters.radar && radarAgo !== 0} />
      </MapLibreMap>

      {/* Everything floating over the map, kept clear of the side safe areas (tab bar column). */}
      <View style={[StyleSheet.absoluteFill, { left: insets.left, right: insets.right }]} pointerEvents="box-none">
      {/* Slim top bar (top-right: on iPad the window controls take the top-left corner). */}
      <View style={[styles.topBar, { top, left: layout.mapLeft + (cameraReserve ? 0 : RAIL_W + 8), right: layout.mapRight + cameraReserve }]} pointerEvents="box-none">
        {useDownloaded && winW >= 700 ? downloadedBadge : null}
        <View style={styles.flex} />
        {/* VFR / IFR Low / IFR High one tap away where there is room (iPad, open Duo); on a phone it is in Layers. */}
        {winW >= 700 && usData ? <ChartSwitch filters={filters} onChange={update} /> : null}
        <Pressable onPress={togglePlanning} style={[styles.chip, planning && styles.chipPlan]} accessibilityRole="button" accessibilityLabel="Flight plan">
          <Text style={[styles.chipText, planning && styles.chipTextOn]}>Plan</Text>
        </Pressable>
        <Pressable onPress={() => void openSearch()} style={[styles.chip, styles.searchChip]} accessibilityRole="search" accessibilityLabel="Search airports">
          <Text style={styles.searchText} numberOfLines={1}>⌕  Airport, navaid, fix</Text>
        </Pressable>
        <View style={styles.chip}>
          <SettingsButton />
        </View>
      </View>

      {/* Narrow screens: the badge sits under the bar, so Plan and search keep their room. */}
      {useDownloaded && winW < 700 ? (
        <View style={[styles.badgeRow, { top: top + 46, left: layout.mapLeft + RAIL_W + 8 }]} pointerEvents="box-none">
          {downloadedBadge}
        </View>
      ) : null}

      {/* Tool rail on the left edge: layers, radar, sectional, zoom. */}
      <View style={[styles.rail, { top: layout.railTop, left: layout.mapLeft }]}>
        <RailButton label="Layers" icon="≡" on={panelOpen} onPress={() => (setSearchOpen(null), setPanelOpen((o) => !o))} />
        <RailButton label="Radar" icon="◉" symbol="cloud.rain.fill" badge="play.fill" on={filters.radar} onPress={() => update({ radar: !filters.radar })} />
        {usData ? <RailButton label="Sectional" icon="▦" on={filters.sectional} onPress={() => update({ sectional: !filters.sectional })} /> : null}
        <View style={styles.railRule} />
        <RailButton label="Zoom in" icon="+" onPress={() => void zoomBy(1)} />
        <RailButton label="Zoom out" icon="−" onPress={() => void zoomBy(-1)} />
      </View>

      {/* Compass and GPS centring: top right, under the search bar. Not bottom right: the radar bar, plan drawer and sheets open there. */}
      <View style={[styles.rail, { top: layout.railTop + 8, right: layout.mapRight, gap: 8 }]}>
        <CompassButton ref={compassRef} following={follow} northUp={northUp} onPress={onCompass} />
        {/* Blue only while the map is held on your position. */}
        <RailButton label={follow ? 'Centred on my position' : 'Centre on my position'} icon="◎" symbol={follow || seeking ? 'location.fill' : 'location'} on={follow || seeking} onPress={() => void onLocate()} />
      </View>

      {panelOpen && (
        // In front of the profile panel, which otherwise covers the lower layers.
        <View style={[styles.floating, { top: layout.railTop, left: layout.mapLeft + RAIL_W + 10, zIndex: 30, elevation: 30 }]} pointerEvents="box-none">
          <FiltersPanel
            aviationStatus={aviation.status}
            hasDownloads={installed.length > 0}
            filters={picked}
            onChange={update}
            onReset={reset}
            onClose={() => setPanelOpen(false)}
            maxHeight={height - layout.railTop - insets.bottom - 80}
          />
        </View>
      )}

      {searchOpen && (
        // Above the route strip (same top), so the search box isn't hidden while planning.
        <View style={[styles.panelWrap, { top: top + 52, right: layout.mapRight, zIndex: 30, elevation: 30 }]} pointerEvents="box-none">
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

      {/* Planning: route strip over the map area, profile / nav log under it. */}
      {planning ? (
        <View style={[styles.stripWrap, { top: top + 52, left: layout.mapLeft, right: layout.mapRight }]} pointerEvents="box-none">
          <RouteStrip
            plan={route}
            model={model}
            onChange={setRoute}
            selected={selected}
            onSelect={setSelected}
            drawer={drawer}
            onDrawer={setDrawer}
            onEdit={() => setEditOpen((o) => !o)}
            onZoom={() => fitRoute(routeBounds(route.waypoints))}
            onClose={closePlanning}
            near={startCenter?.center ?? START.center}
          />
        </View>
      ) : null}
      {planning && drawer && layout.drawerH > 0 ? (
        // Beside the tool rail, not over it: zoom out and the rest stay in reach with the panel open.
        <View style={[styles.drawerWrap, { bottom: layout.bottom, height: layout.drawerH, left: layout.mapLeft + RAIL_W + 8, right: layout.mapRight }]}>
          <RouteDrawer plan={route} model={model} tab={drawer} onTab={setDrawer} onChange={setRoute} />
        </View>
      ) : null}

      {filters.radar ? (
        <View style={[styles.radarWrap, { bottom: layout.radarBottom, left: layout.mapLeft + RAIL_W + 10, right: layout.mapRight }]} pointerEvents="box-none">
          <RadarSlot value={radarAgo} onChange={setRadarAgo} />
        </View>
      ) : null}

      {/* Side column (landscape) / bottom sheet (portrait): planner form, airport page, TFR. */}
      {layout.panel ? (
        <View style={[styles.panelBox, layout.panelStyle]} pointerEvents="box-none">
          {layout.panel === 'airport' && open?.kind === 'airport' ? (
            <AirportPanel ident={open.ident} onClose={() => setOpen(null)} {...airportActions} compact={phone} dragHandlers={wide ? undefined : sheetPan.panHandlers} />
          ) : layout.panel === 'tfr' && open?.kind === 'tfr' ? (
            <TfrPanel list={open.list} index={open.index} onSelect={(index) => setOpen({ ...open, index })} onClose={() => setOpen(null)} />
          ) : layout.panel === 'planner' ? (
            <RoutePlanner route={route} onChange={setRoute} onClose={() => setEditOpen(false)} near={startCenter?.center ?? START.center} onFocus={fitRoute} />
          ) : null}
        </View>
      ) : null}

      {/* Charts: upright in the right column (landscape); full height with a map inset (portrait). */}
      {chart ? (
        <View style={[styles.chartBox, layout.chartStyle]}>
          <ChartViewer chart={chart} />
          {chartSwapped ? (
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setChartSwapped(false)} accessibilityRole="button" accessibilityLabel="Show the chart" />
          ) : null}
        </View>
      ) : null}

      {layout.inset ? (
        <MapInset
          mapStyle={mapStyle}
          route={route}
          area={{ top: top + 52, bottom: layout.bottom, left: 0, right: 0 }}
          focus={chart && chartAt ? { center: chartAt, zoom: 12 } : undefined}
          showPosition={locating}
          label={width < 500 ? 'Map' : chart ? 'Map · tap to swap' : 'Map · tap to open'}
          onPress={() => (chart ? setChartSwapped(true) : (setEditOpen(false), setOpen(null)))}
          // Small on narrow screens (folded iPhone Duo, phones) so it covers less of the form; drag to move.
          width={width < 500 ? 124 : Math.min(300, width * 0.42)}
          height={width < 500 ? 104 : Math.min(220, height * 0.24)}
        />
      ) : null}

      {failed && !offline && (
        <View style={[styles.error, { bottom: insets.bottom + 16 }]}>
          <Text style={styles.errorText}>The map could not load. Check your connection and try again.</Text>
        </View>
      )}
      </View>
    </View>
  );
}

function RailButton({ label, icon, symbol, badge, on, onPress }: { label: string; icon: string; symbol?: SFSymbol; badge?: SFSymbol; on?: boolean; onPress: () => void }) {
  const color = on ? '#fff' : '#1a1f26';
  const text = <Text style={[styles.railIcon, on && styles.railIconOn]}>{icon}</Text>;
  return (
    <Pressable onPress={onPress} style={[styles.railBtn, on && styles.railBtnOn]} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: !!on }} hitSlop={2}>
      {symbol ? (
        <View>
          <SymbolView name={symbol} size={22} tintColor={color} type="monochrome" fallback={text} />
          {badge ? (
            <View style={[styles.railBadge, on && styles.railBadgeOn]}>
              <SymbolView name={badge} size={8} tintColor={on ? '#208AEF' : '#fff'} type="monochrome" fallback={null} />
            </View>
          ) : null}
        </View>
      ) : (
        text
      )}
    </Pressable>
  );
}

function RadarSlot({ value, onChange }: { value: number; onChange: (minutesAgo: number) => void }) {
  return (
    <View style={styles.radarBar}>
      <RadarTimeline value={value} onChange={onChange} />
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
  badgeRow: { position: 'absolute' },
  chartWrap: { position: 'absolute', left: 12 },
  flex: { flex: 1 },
  chipPlan: { backgroundColor: '#a0169f' },
  searchChip: { flexShrink: 1, minWidth: 0, maxWidth: 320 },
  searchText: { fontSize: 15, color: '#7a8392' },
  rail: {
    position: 'absolute',
    width: RAIL_W,
    paddingVertical: 4,
    alignItems: 'center',
    gap: 2,
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderRadius: 14,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  railBtn: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  railBtnOn: { backgroundColor: '#208AEF' },
  railIcon: { fontSize: 20, color: '#1a1f26' },
  railIconOn: { color: '#fff' },
  // Small play badge on the radar button: the radar plays as a loop.
  railBadge: { position: 'absolute', right: -7, bottom: -5, width: 15, height: 15, borderRadius: 8, backgroundColor: '#208AEF', alignItems: 'center', justifyContent: 'center', paddingLeft: 1, borderWidth: 1.5, borderColor: '#fff' },
  railBadgeOn: { backgroundColor: '#fff', borderColor: '#208AEF' },
  railRule: { width: 28, height: StyleSheet.hairlineWidth, backgroundColor: '#d0d5dc', marginVertical: 4 },
  floating: { position: 'absolute' },
  radarWrap: { position: 'absolute', alignItems: 'flex-start' },
  radarBar: { width: '100%', maxWidth: 560 },
  panelBox: { alignItems: 'flex-end' },
  chartBox: { borderRadius: 16, overflow: 'hidden' },
  stripWrap: { position: 'absolute', left: 12, right: 12 },
  drawerWrap: { position: 'absolute', left: 12, right: 12 },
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
