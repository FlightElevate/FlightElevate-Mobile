import { useEffect, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import * as Sharing from 'expo-sharing';

import { savedChart } from './aviation/charts';

/**
 * FAA charts (approach plates, SIDs, STARs, airport diagrams, Chart Supplement pages) inside
 * the app, like the website's chart viewer: a page-shaped card on the left with the map
 * around it, so the airport screen on the right stays open; full screen on phones.
 * The PDF is saved on the device the first time, so it opens again without signal.
 *
 * Open one from anywhere with openChart(url, name).
 */
type OpenChart = { url: string; name: string } | null;
let current: OpenChart = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function openChart(url: string, name: string) {
  current = { url, name };
  emit();
}
export function closeChart() {
  current = null;
  emit();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const useOpenChart = () => useSyncExternalStore(subscribe, () => current);

export default function ChartViewer({ chart }: { chart: NonNullable<OpenChart> }) {
  // undefined while saving/downloading, null when it can't be had.
  const [file, setFile] = useState<{ url: string; uri: string | null | undefined }>({ url: chart.url, uri: undefined });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setFile({ url: chart.url, uri: undefined });
    savedChart(chart.url).then(
      (uri) => live && setFile({ url: chart.url, uri }),
      () => live && setFile({ url: chart.url, uri: null }),
    );
    return () => {
      live = false;
    };
  }, [chart.url, attempt]);

  const uri = file.url === chart.url ? file.uri : undefined;
  const folder = uri ? uri.slice(0, uri.lastIndexOf('/') + 1) : undefined;

  const share = async () => {
    if (uri && (await Sharing.isAvailableAsync().catch(() => false))) {
      await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: chart.name }).catch(() => {});
    } else {
      await Share.share({ message: chart.url, title: chart.name }).catch(() => {});
    }
  };

  return (
    <View style={styles.card} accessibilityViewIsModal accessibilityLabel={chart.name}>
      <View style={styles.header}>
        <Text style={styles.title} numberOfLines={1}>
          {chart.name}
        </Text>
        <Pressable onPress={() => void share()} hitSlop={10} accessibilityRole="button" accessibilityLabel="Share PDF">
          <Text style={styles.action}>Share</Text>
        </Pressable>
        <Pressable onPress={closeChart} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close chart">
          <Text style={styles.done}>Done</Text>
        </Pressable>
      </View>
      {uri === undefined && (
        <View style={styles.center}>
          <ActivityIndicator />
          <Text style={styles.muted}>Opening chart…</Text>
        </View>
      )}
      {uri === null && (
        <View style={styles.center}>
          <Text style={styles.muted}>This chart isn&apos;t saved on this device yet and can&apos;t be downloaded now. Check your connection.</Text>
          <Pressable onPress={() => setAttempt((a) => a + 1)} style={styles.retry} accessibilityRole="button">
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      )}
      {uri ? (
        <WebView
          key={uri}
          source={{ uri }}
          originWhitelist={['*']}
          allowFileAccess
          allowingReadAccessToURL={folder}
          style={styles.pdf}
          startInLoadingState
        />
      ) : null}
      <Text style={styles.note}>FAA chart. Check the cycle date on the chart before use.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 16,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#d0d5dc',
  },
  title: { flex: 1, fontSize: 16, fontWeight: '700', color: '#0f172a' },
  action: { fontSize: 16, color: '#1976d2' },
  done: { fontSize: 16, fontWeight: '600', color: '#1976d2' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  muted: { fontSize: 14, color: '#64748b', textAlign: 'center' },
  retry: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 10, backgroundColor: '#e8f1fb' },
  retryText: { color: '#1976d2', fontWeight: '600' },
  pdf: { flex: 1, backgroundColor: '#fff' },
  note: { fontSize: 11, color: '#94a3b8', paddingHorizontal: 16, paddingVertical: 6 },
});
