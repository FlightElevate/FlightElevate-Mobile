import { layers, namedFlavor } from '@protomaps/basemaps';
import type { MapProps } from '@maplibre/maplibre-react-native';

import { MAP_IFR_HIGH_URL, MAP_IFR_LOW_URL, MAP_SECTIONAL_URL, MAP_TILES_URL } from '@/config';
import type { InstalledRegion } from './offlineRegions';

type StyleSpec = Exclude<MapProps['mapStyle'], string>;
type StyleLayer = StyleSpec['layers'][number];

// Same fonts and icons as the website.
const GLYPHS_URL = 'https://protomaps.github.io/basemaps-assets/fonts/{fontstack}/{range}.pbf';
const SPRITE_URL = 'https://protomaps.github.io/basemaps-assets/sprites/v4/light';

// Same colors the website uses on top of the Protomaps "light" flavor.
const FLAVOR = {
  ...namedFlavor('light'),
  background: '#8fc3ea',
  earth: '#eceedb',
  water: '#8fc3ea',
  ocean_label: '#3d78a8',
};

/** Source id of the FAA sectional chart; NativeMap adds its layer and shows or hides it. */
export const SECTIONAL_SOURCE_ID = 'sectional';
/** FAA IFR enroute charts from R2, shown for the IFR Low / IFR High chart presets. */
export const IFR_LOW_SOURCE_ID = 'ifr-low';
export const IFR_HIGH_SOURCE_ID = 'ifr-high';

/** Empty layer between the base map (+ sectional) and the overlays. */
export const OVERLAY_ANCHOR_ID = 'fe-overlay-anchor';

/** The basemap's layers (roads, water, labels...), which the filters show and hide. */
export const BASEMAP_LAYERS = layers('world', FLAVOR, { lang: 'en' });

/** Ids for a downloaded country's copy of a source or layer. */
export const regionId = (id: string, region: string) => `${id}@${region}`;

/** A downloaded country's copy of the basemap layers (all but the background). */
export function regionBasemapLayers(region: string) {
  return BASEMAP_LAYERS.filter((layer) => layer.type !== 'background').map(
    (layer) => ({ ...layer, id: regionId(layer.id, region), source: regionId('world', region) }) as StyleLayer,
  );
}

/**
 * World basemap and FAA sectional from R2 (tiles.flightelevate.com), plus a local copy of both
 * for every country downloaded to the phone. NativeMap shows either the online or the
 * downloaded layers by switching visibility, so going offline does not reload the map.
 * The style is rebuilt only when a country is downloaded or deleted.
 */
export function buildMapStyle(regions: InstalledRegion[]): StyleSpec {
  const sources: StyleSpec['sources'] = {
    world: {
      type: 'vector',
      url: `pmtiles://${MAP_TILES_URL}`,
      attribution: '© OpenStreetMap contributors, Protomaps',
    },
    [SECTIONAL_SOURCE_ID]: {
      type: 'raster',
      url: `pmtiles://${MAP_SECTIONAL_URL}`,
      tileSize: 256,
      attribution: 'Sectional charts: FAA',
    },
    [IFR_LOW_SOURCE_ID]: { type: 'raster', url: `pmtiles://${MAP_IFR_LOW_URL}`, tileSize: 256, attribution: 'IFR enroute charts: FAA' },
    [IFR_HIGH_SOURCE_ID]: { type: 'raster', url: `pmtiles://${MAP_IFR_HIGH_URL}`, tileSize: 256, attribution: 'IFR enroute charts: FAA' },
  };
  const regionLayers: StyleLayer[] = [];

  for (const region of regions) {
    if (region.files.basemap) {
      sources[regionId('world', region.id)] = { type: 'vector', url: `pmtiles://${region.files.basemap}` };
      regionLayers.push(...regionBasemapLayers(region.id));
    }
    // IFR add-ons downloaded for this region.
    for (const [kind, sourceId] of [['ifr-low', IFR_LOW_SOURCE_ID], ['ifr-high', IFR_HIGH_SOURCE_ID]] as const) {
      const file = region.files[kind];
      if (file) sources[regionId(sourceId, region.id)] = { type: 'raster', url: `pmtiles://${file}`, tileSize: 256 };
    }
    if (region.files.sectional) {
      sources[regionId(SECTIONAL_SOURCE_ID, region.id)] = {
        type: 'raster',
        url: `pmtiles://${region.files.sectional}`,
        tileSize: 256,
      };
    }
  }

  return {
    version: 8,
    glyphs: GLYPHS_URL,
    sprite: SPRITE_URL,
    sources,
    // Invisible marker at the top of the base map. The sectional is always inserted just below it
    // and every overlay (airspace, airports, route, weather) is added above it, so the chart can
    // never end up covering them, even after the style reloads (e.g. when a region downloads).
    layers: [...BASEMAP_LAYERS, ...regionLayers, { id: OVERLAY_ANCHOR_ID, type: 'background', paint: { 'background-opacity': 0 } }],
  } as StyleSpec;
}
