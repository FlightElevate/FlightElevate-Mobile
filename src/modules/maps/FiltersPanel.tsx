import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import type { AviationStatus } from './aviationData';
import ChartSwitch from './ChartSwitch';
import { countriesText, hasCountry } from './countries';
import { AVIATION_ROWS, FILTER_ROWS, filterOff, SECTIONAL_OPACITIES, WEATHER_ROWS, type Filters } from './mapFilters';

function offlineText({ savedAt, updating, offline }: AviationStatus): string {
  if (updating) return savedAt ? 'Updating saved aviation data…' : 'Saving aviation data for offline use…';
  if (!savedAt) return offline ? 'No signal: aviation data will save when you are online.' : 'Aviation data not saved yet.';
  const when = new Date(savedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `Saved for offline use (updated ${when})${offline ? ' · no signal, using saved copy' : ''}.`;
}

type Props = {
  aviationStatus: AviationStatus;
  /** At least one chart region is downloaded (Downloads tab). */
  hasDownloads: boolean;
  filters: Filters;
  onChange: (change: Partial<Filters>) => void;
  onReset: () => void;
  onClose: () => void;
  maxHeight: number;
};

/** The map's layers panel: what the map shows. Chart downloads live in the Downloads tab. */
export default function FiltersPanel({ aviationStatus, hasDownloads, filters, onChange, onReset, onClose, maxHeight }: Props) {
  return (
    <View style={[styles.panel, { maxHeight }]}>
      <View style={styles.header}>
        <Text style={styles.title}>Layers</Text>
        <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close layers">
          <Text style={styles.close}>Done</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {hasCountry('US') ? (
          <>
            <Text style={styles.section}>CHART</Text>
            <View style={styles.chartRow}>
              <ChartSwitch filters={filters} onChange={onChange} compact />
            </View>
          </>
        ) : (
          <Text style={[styles.note, styles.countryNote]}>Your map data covers {countriesText()}. The grey layers are United States data.</Text>
        )}

        <Text style={styles.section}>AVIATION</Text>
        {AVIATION_ROWS.map(({ key, label }) => (
          <View key={key} style={styles.row}>
            <Text style={[styles.label, filterOff(key) && styles.off]}>{label}</Text>
            <Switch value={filters[key] && !filterOff(key)} disabled={filterOff(key)} onValueChange={(on) => onChange({ [key]: on })} />
          </View>
        ))}
        <Text style={styles.note}>{offlineText(aviationStatus)}</Text>

        <Text style={[styles.section, styles.sectionGap]}>WEATHER</Text>
        {WEATHER_ROWS.map(({ key, label }) => (
          <View key={key} style={styles.row}>
            <Text style={styles.label}>{label}</Text>
            <Switch value={filters[key]} onValueChange={(on) => onChange({ [key]: on })} />
          </View>
        ))}
        <Text style={styles.note}>Live: needs signal. METARs and TFRs show the last copy when offline.</Text>

        <Text style={[styles.section, styles.sectionGap]}>BASEMAP</Text>
        {FILTER_ROWS.map(({ key, label }) => (
          <View key={key}>
            <View style={styles.row}>
              <Text style={[styles.label, filterOff(key) && styles.off]}>{label}</Text>
              <Switch value={filters[key] && !filterOff(key)} disabled={filterOff(key)} onValueChange={(on) => onChange({ [key]: on })} />
            </View>

            {key === 'sectional' && filters.sectional && !filterOff(key) && (
              <View style={styles.opacityRow}>
                <Text style={styles.muted}>Opacity</Text>
                <View style={styles.segments}>
                  {SECTIONAL_OPACITIES.map((value) => {
                    const selected = filters.sectionalOpacity === value;
                    return (
                      <Pressable
                        key={value}
                        onPress={() => onChange({ sectionalOpacity: value })}
                        style={[styles.segment, selected && styles.segmentOn]}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                      >
                        <Text style={[styles.segmentText, selected && styles.segmentTextOn]}>
                          {Math.round(value * 100)}%
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            )}
          </View>
        ))}

        <Text style={[styles.section, styles.sectionGap]}>OFFLINE</Text>
        {hasDownloads ? (
          <View style={styles.row}>
            <Text style={styles.label}>Use downloaded maps only</Text>
            <Switch value={filters.preferDownloaded} onValueChange={(on) => onChange({ preferDownloaded: on })} />
          </View>
        ) : null}
        <Text style={styles.note}>
          Download sectional charts for flying without signal in the Downloads tab. Without signal the map switches to
          them by itself.
        </Text>


        <Pressable onPress={onReset} style={styles.reset} accessibilityRole="button">
          <Text style={styles.resetText}>Reset to defaults</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    width: 320,
    maxWidth: '92%',
    backgroundColor: '#fff',
    borderRadius: 16,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#d6dbe1',
  },
  title: { fontSize: 17, fontWeight: '700', color: '#1a1f26' },
  close: { fontSize: 16, fontWeight: '600', color: '#208AEF' },
  content: { padding: 16, paddingTop: 12 },
  section: { fontSize: 12, fontWeight: '700', letterSpacing: 1, color: '#5b6573', marginBottom: 4 },
  sectionGap: { marginTop: 16 },
  chartRow: { paddingTop: 6, paddingBottom: 14 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
  },
  label: { fontSize: 15, color: '#1a1f26', flexShrink: 1, paddingRight: 12 },
  off: { color: '#9aa3af' },
  countryNote: { paddingBottom: 14 },
  muted: { fontSize: 14, color: '#5b6573' },
  note: { fontSize: 13, color: '#5b6573', paddingTop: 2 },
  opacityRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 8,
  },
  segments: { flexDirection: 'row', gap: 4 },
  segment: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, backgroundColor: '#eef1f4' },
  segmentOn: { backgroundColor: '#208AEF' },
  segmentText: { fontSize: 13, fontWeight: '600', color: '#1a1f26' },
  segmentTextOn: { color: '#fff' },
  reset: { marginTop: 16, alignSelf: 'flex-start' },
  resetText: { fontSize: 15, color: '#208AEF', fontWeight: '600' },
});
