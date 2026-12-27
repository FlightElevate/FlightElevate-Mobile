import { useEffect, useMemo, useState } from 'react';
import { Alert, Platform, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '@/modules/auth/AuthContext';
import { Banner, Body, Button, Card, Field, Heading, Screen, SettingsButton, Title, useColors } from '@/modules/ui';
import {
  ADD_ON_LABELS,
  cancelDownload,
  downloadAddOn,
  downloadRegion,
  regionAddOns,
  removeAddOn,
  formatBytes,
  refreshCatalog,
  regionLevels,
  removeRegion,
  useOfflineRegions,
  type DetailLevel,
  type Region,
} from './offlineRegions';
import { usDataOffNote, useMapCountries } from './countries';
import { chartUrlsInBbox, loadChartsIndex } from './aviation/charts';
import { AVG_PLATE_BYTES, cancelPlates, downloadPlates, removePlates, usePlatePacks } from './aviation/platePacks';
type Plates = ReturnType<typeof usePlatePacks>;

const LEVEL_NAMES: Record<DetailLevel, string> = { standard: 'Standard', detailed: 'Detailed' };

type Downloads = ReturnType<typeof useOfflineRegions>;

function confirmDelete(region: { id: string; name: string }) {
  // The region's plates go with it.
  const remove = () => {
    removeRegion(region.id);
    void removePlates(region.id);
  };
  if (Platform.OS === 'web') return remove();
  Alert.alert(`Delete ${region.name}?`, 'It is removed from this device. You can download it again any time.', [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: remove },
  ]);
}

/** One region: status and its actions (Download per level, Update, Detailed, Delete). */
function RegionRow({ region, downloads, plates, plateCount }: { region: Region; downloads: Downloads; plates: Plates; plateCount: number }) {
  const c = useColors();
  const { catalog, installed, download, outdated } = downloads;
  const saved = installed[region.id];
  const active = download?.id === region.id;
  const busy = !!download;
  const inCatalog = catalog.some((r) => r.id === region.id);
  const levels = inCatalog ? regionLevels(region) : [];
  const upgrade = saved && levels.find((l) => l.level === 'detailed' && saved.level !== 'detailed');
  const needsUpdate = outdated.includes(region.id);

  let status: string;
  if (active) {
    const percent = download.totalBytes > 0 ? Math.round((download.bytesWritten / download.totalBytes) * 100) : 0;
    status = `Downloading… ${percent}% of ${formatBytes(download.totalBytes)}`;
  } else if (saved) {
    status = `Downloaded · ${formatBytes(saved.bytes)}${saved.level === 'detailed' ? ' · Detailed' : ''}${
      needsUpdate ? ' · update available' : ''
    }`;
  } else {
    status = levels.map((l) => `${levels.length > 1 ? `${LEVEL_NAMES[l.level]} ` : ''}${formatBytes(l.bytes)}`).join(' · ');
  }

  return (
    <View style={[styles.row, { borderTopColor: c.border }]}>
      {/* The region and its download on top; plates and IFR as lines below, buttons on the same right edge. */}
      <View style={styles.rowTop}>
      <View style={styles.rowText}>
        <Text style={[styles.name, { color: c.text }]}>
          {saved && !active ? '✓ ' : ''}
          {region.name}
        </Text>
        <Text style={[styles.status, { color: needsUpdate ? c.warning : c.muted }]}>{status}</Text>
        {active && (
          <View style={[styles.track, { backgroundColor: c.chip }]}>
            <View
              style={[
                styles.fill,
                {
                  backgroundColor: c.accent,
                  width: `${download.totalBytes > 0 ? Math.min(100, (download.bytesWritten / download.totalBytes) * 100) : 0}%`,
                },
              ]}
            />
          </View>
        )}
      </View>
      <View style={styles.actions}>
        {active ? (
          <Button title="Cancel" variant="secondary" size="small" onPress={cancelDownload} />
        ) : saved ? (
          <>
            {inCatalog && needsUpdate && (
              <Button title="Update" size="small" disabled={busy} onPress={() => downloadRegion(region, saved.level)} />
            )}
            {upgrade && (
              <Button title="Detailed" variant="secondary" size="small" disabled={busy} onPress={() => downloadRegion(region, 'detailed')} />
            )}
            <Button title="Delete" variant="danger" size="small" onPress={() => confirmDelete(region)} />
          </>
        ) : (
          levels.map((l) => (
            <Button
              key={l.level}
              title={levels.length > 1 ? LEVEL_NAMES[l.level] : 'Download'}
              variant={l.level === 'standard' ? 'primary' : 'secondary'}
              size="small"
              disabled={busy}
              onPress={() => downloadRegion(region, l.level)}
            />
          ))
        )}
      </View>
      </View>
      {saved && inCatalog && !active ? <AddOnsLine region={region} downloads={downloads} /> : null}
      <PlatesLine region={region} plates={plates} count={plateCount} />
    </View>
  );
}

/** IFR Low / IFR High for a downloaded region, one line each like Plates (US lower 48). */
function AddOnsLine({ region, downloads }: { region: Region; downloads: Downloads }) {
  const c = useColors();
  const saved = downloads.installed[region.id];
  const addOns = regionAddOns(region);
  if (!saved || !addOns.length) return null;
  return (
    <>
      {addOns.map((f) => {
        const kind = f.kind as keyof typeof ADD_ON_LABELS;
        const have = !!saved.files[kind];
        return (
          <View key={kind} style={styles.platesRow}>
            <Text style={[styles.status, { color: c.muted, flex: 1 }]}>
              {have ? '✓ ' : ''}
              {ADD_ON_LABELS[kind]} · {formatBytes(f.bytes)}
            </Text>
            <Button
              title={have ? `Remove ${ADD_ON_LABELS[kind]}` : `+ ${ADD_ON_LABELS[kind]}`}
              variant="secondary"
              size="small"
              disabled={!!downloads.download}
              onPress={() => (have ? removeAddOn(region.id, kind) : void downloadAddOn(region, kind))}
            />
          </View>
        );
      })}
    </>
  );
}

/**
 * A region's plates (FAA approach, departure and arrival charts and airport diagrams for the
 * airports in it): an option next to the region download, saved per 28-day cycle.
 */
function PlatesLine({ region, plates, count }: { region: Region; plates: Plates; count: number }) {
  const c = useColors();
  const pack = plates.packs[region.id];
  const job = plates.job;
  const running = job?.id === region.id;
  if (!count && !pack) return null;
  const outdated = !!pack && !!plates.cycle && pack.cycle !== plates.cycle;

  let text: string;
  if (running) text = job.total ? `Plates: ${job.done} of ${job.total}…` : 'Plates: getting the list…';
  else if (pack) text = `✓ Plates · ${pack.count} · ${formatBytes(pack.bytes)} · cycle ${pack.cycle}${outdated ? ' · new cycle out' : ''}`;
  else text = `Plates: ${count} charts · about ${formatBytes(count * AVG_PLATE_BYTES)}`;

  return (
    <View style={styles.platesRow}>
      <Text style={[styles.status, { color: outdated ? c.warning : c.muted, flex: 1 }]}>{text}</Text>
      {running ? (
        <Button title="Stop" variant="secondary" size="small" onPress={cancelPlates} />
      ) : !pack || outdated ? (
        <Button
          title={pack ? 'Update plates' : 'Plates'}
          variant="secondary"
          size="small"
          disabled={!!job}
          onPress={() => void downloadPlates(region.id, region.bbox)}
        />
      ) : (
        <Button title="Remove plates" variant="secondary" size="small" disabled={!!job} onPress={() => void removePlates(region.id)} />
      )}
    </View>
  );
}

/** Plates per region in the current cycle (0 outside the US or before the chart list loads). */
function usePlateCounts(regions: Region[]): Record<string, number> {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const key = regions.map((r) => r.id).join(',');
  useEffect(() => {
    let live = true;
    loadChartsIndex()
      .then((idx) => {
        if (!live || !idx) return;
        setCounts(Object.fromEntries(regions.map((r) => [r.id, chartUrlsInBbox(idx, r.bbox).length])));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return counts;
}

/**
 * Downloads tab: sectional chart regions (and countries) to save on the device for flying without
 * signal. The map uses them automatically when there is no signal.
 */
export default function DownloadsScreen() {
  const { user } = useAuth();
  const usOff = usDataOffNote(useMapCountries(user?.map_countries).key ?? 'all');
  const downloads = useOfflineRegions();
  const plates = usePlatePacks();
  const { catalog, installed, error, loading, outdated, download } = downloads;
  const [query, setQuery] = useState('');

  const saved = Object.values(installed);
  const usedBytes = saved.reduce((sum, r) => sum + r.bytes, 0);

  // Downloaded regions stay listed even when the list can't be fetched (offline).
  const rows: Region[] = useMemo(
    () => [
      ...catalog,
      ...saved
        .filter((r) => !catalog.some((c) => c.id === r.id))
        .map((r) => ({ id: r.id, name: r.name, group: r.group, files: [], bbox: r.bbox, maxzoom: r.maxzoom })),
    ],
    [catalog, installed], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const plateCounts = usePlateCounts(rows);
  const shown = query.trim()
    ? rows.filter((r) => `${r.name} ${r.group ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()))
    : rows;
  const groups = [...new Set(shown.map((r) => r.group ?? 'Other'))];

  if (!user?.can_use_map) {
    return (
      <Screen>
        <Title right={<SettingsButton />}>Downloads</Title>
        <Card>
          <Body style={{ fontWeight: '700' }}>Coming soon</Body>
          <Body muted>Offline sectional charts and maps for flying without signal.</Body>
        </Card>
      </Screen>
    );
  }

  // One after another, so each finishes (or fails) cleanly before the next starts.
  const updateAll = async () => {
    for (const region of catalog.filter((r) => outdated.includes(r.id))) {
      await downloadRegion(region, installed[region.id]?.level ?? 'standard');
    }
  };

  return (
    <Screen refreshControl={<RefreshControl refreshing={loading && catalog.length > 0} onRefresh={refreshCatalog} />}>
      <Title right={<SettingsButton />}>Downloads</Title>

      <Card>
        <Body style={{ fontWeight: '700' }}>
          {saved.length === 0
            ? 'No charts downloaded yet'
            : `${saved.length} ${saved.length === 1 ? 'region' : 'regions'} downloaded · ${formatBytes(usedBytes)}`}
        </Body>
        <Body muted>
          Download the sectional charts you fly in. Each includes the chart and the basemap for its area. Without signal
          the map switches to them by itself. Add Plates to a region to save its airport diagrams and procedures for
          offline use (they update every 28 days). Keep the app open while a download runs.
        </Body>
        {outdated.length > 0 && (
          <View style={styles.cardAction}>
            <Button
              title={`Update ${outdated.length === 1 ? '1 region' : `${outdated.length} regions`}`}
              size="small"
              disabled={!!download}
              onPress={updateAll}
            />
          </View>
        )}
      </Card>

      {usOff ? <Banner>{`${usOff} Sectional charts you download won’t show on the map until it is on.`}</Banner> : null}
      {error ? <Banner>{error}</Banner> : null}
      {plates.error ? <Banner>{plates.error}</Banner> : null}

      <Field
        label="Search"
        placeholder="Chart or country, e.g. Miami"
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        clearButtonMode="while-editing"
      />

      {rows.length === 0 && (
        <Card>
          <Body muted>{loading ? 'Loading the list of charts…' : 'No charts available. Connect to the internet to see the list.'}</Body>
        </Card>
      )}
      {rows.length > 0 && shown.length === 0 && <Body muted>No chart matches “{query}”.</Body>}

      {groups.map((group) => (
        <View key={group}>
          <Heading>{group}</Heading>
          <Card style={styles.list}>
            {shown
              .filter((r) => (r.group ?? 'Other') === group)
              .map((region) => (
                <RegionRow key={region.id} region={region} downloads={downloads} plates={plates} plateCount={plateCounts[region.id] ?? 0} />
              ))}
          </Card>
        </View>
      ))}

      {saved.length > 0 && (
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            Alert.alert('Delete all downloads?', `Frees ${formatBytes(usedBytes)} on this device.`, [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Delete all', style: 'destructive', onPress: () => saved.forEach((r) => removeRegion(r.id)) },
            ])
          }
          style={styles.deleteAll}
        >
          <Text style={styles.deleteAllText}>Delete all downloads</Text>
        </Pressable>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { paddingVertical: 0 },
  row: {
    gap: 8,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  rowText: { flex: 1, gap: 2 },
  name: { fontSize: 17, fontWeight: '600' },
  status: { fontSize: 14 },
  actions: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  track: { height: 6, borderRadius: 3, overflow: 'hidden', marginTop: 6 },
  fill: { height: 6, borderRadius: 3 },
  platesRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  cardAction: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 8 },
  deleteAll: { alignSelf: 'center', paddingVertical: 12 },
  deleteAllText: { fontSize: 15, fontWeight: '600', color: '#D93025' },
});
