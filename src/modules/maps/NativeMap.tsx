import { memo, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Camera, Layer, Map as MapLibreMap, type LayerProps } from '@maplibre/maplibre-react-native';
import { useNetInfo } from '@react-native-community/netinfo';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SettingsButton } from '@/modules/ui';
import AviationLayers from './AviationLayers';
import { useAviationData } from './aviationData';
import FiltersPanel from './FiltersPanel';
import { filterForLayer, FILTERABLE_LAYERS, useMapFilters } from './mapFilters';
import { BASEMAP_LAYERS, buildMapStyle, regionId, SECTIONAL_SOURCE_ID } from './mapStyle';
import { useInstalledRegions } from './offlineRegions';

// Centre of the continental US, zoomed out far enough to see it all.
const START = { center: [-98.5, 39.5] as [number, number], zoom: 3.5 };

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
  return <Layer id={id} type="raster" source={source} layout={layout} paint={paint} />;
});

/** The real map (iOS and Android). The web build uses NativeMap.web.tsx instead. */
export default function NativeMap() {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { filters, update, reset } = useMapFilters();
  const aviation = useAviationData();
  const installedById = useInstalledRegions();
  const net = useNetInfo();
  const [panelOpen, setPanelOpen] = useState(false);
  const [failed, setFailed] = useState(false);

  const installed = useMemo(() => Object.values(installedById), [installedById]);
  const mapStyle = useMemo(() => buildMapStyle(installed), [installed]);

  // Offline (or "use downloaded maps only"), draw the downloaded regions instead of R2.
  const offline = net.isInternetReachable === false;
  const useDownloaded = installed.length > 0 && (offline || filters.preferDownloaded);
  const top = insets.top + 8;

  return (
    <View style={styles.fill}>
      <MapLibreMap
        style={styles.fill}
        mapStyle={mapStyle}
        compass
        scaleBar
        onDidFailLoadingMap={() => setFailed(true)}
        onDidFinishLoadingMap={() => setFailed(false)}
      >
        <Camera initialViewState={START} />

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
        />
      </MapLibreMap>

      {/* Buttons sit top-right: on iPad the window controls take the top-left corner. */}
      <View style={[styles.topBar, { top }]} pointerEvents="box-none">
        {useDownloaded && (
          <View style={[styles.chip, styles.badge]}>
            <Text style={styles.badgeText}>{offline ? 'Offline · downloaded maps' : 'Downloaded maps'}</Text>
          </View>
        )}
        <Pressable
          onPress={() => update({ sectional: !filters.sectional })}
          style={[styles.chip, filters.sectional && styles.chipOn]}
          accessibilityRole="switch"
          accessibilityState={{ checked: filters.sectional }}
        >
          <Text style={[styles.chipText, filters.sectional && styles.chipTextOn]}>Sectional</Text>
        </Pressable>
        <Pressable
          onPress={() => setPanelOpen((open) => !open)}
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
