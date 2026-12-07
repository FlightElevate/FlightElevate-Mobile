// VFR / IFR Low / IFR High: switches a whole set of map layers at once (the website's chart presets).
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { CHART_PRESETS, chartChange, type Filters } from './mapFilters';

export default function ChartSwitch({ filters, onChange, compact = false }: { filters: Filters; onChange: (change: Partial<Filters>) => void; compact?: boolean }) {
  return (
    <View style={[styles.group, compact && styles.compact]} accessibilityRole="tablist" accessibilityLabel="Chart type">
      {CHART_PRESETS.map((p) => {
        const on = filters.chart === p.key;
        return (
          <Pressable
            key={p.key}
            onPress={() => onChange(chartChange(filters, p.key))}
            style={[styles.btn, compact && styles.btnCompact, on && styles.btnOn]}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={`${p.label} chart`}
          >
            <Text style={[styles.text, on && styles.textOn]}>{p.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { flexDirection: 'row', borderRadius: 10, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.97)', borderWidth: StyleSheet.hairlineWidth, borderColor: '#d6dbe1' },
  compact: { alignSelf: 'flex-start' },
  btn: { paddingHorizontal: 14, paddingVertical: 9 },
  btnCompact: { paddingHorizontal: 12, paddingVertical: 7 },
  btnOn: { backgroundColor: '#1a1f26' },
  text: { fontSize: 15, fontWeight: '600', color: '#1a1f26' },
  textOn: { color: '#fff' },
});
