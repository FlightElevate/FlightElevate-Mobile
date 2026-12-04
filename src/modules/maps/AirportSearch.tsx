import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { loadAirportIndex, searchAirports, type IndexedAirport } from './aviation';

const KIND_NAMES: Record<string, string> = { L: 'Large airport', M: 'Medium airport', S: 'Small airport', W: 'Seaplane base' };

type Props = {
  /** [lon, lat] to rank equal matches by distance (map centre or GPS). */
  near: [number, number] | null;
  onSelect: (airport: IndexedAirport) => void;
  onClose: () => void;
  maxHeight: number;
};

/**
 * Airport search over the map, like the website's: by identifier (KIMM, IMM, 3I4, JFK) or by
 * words in the name. Uses the airport list saved on the device, so it works without signal.
 */
export default function AirportSearch({ near, onSelect, onClose, maxHeight }: Props) {
  const [index, setIndex] = useState<IndexedAirport[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let live = true;
    loadAirportIndex().then(
      (list) => live && setIndex(list),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, []);

  const results = useMemo(
    () => (index && query.trim() ? searchAirports(index, query, { limit: 30, near }) : []),
    [index, query, near],
  );

  return (
    <View style={[styles.panel, { maxHeight }]}>
      <View style={styles.header}>
        <TextInput
          autoFocus
          value={query}
          onChangeText={setQuery}
          placeholder="Airport code or name, e.g. KIND or Lancaster"
          placeholderTextColor="#8a93a0"
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="search"
          clearButtonMode="while-editing"
          style={styles.input}
          accessibilityLabel="Search airports"
        />
        <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button">
          <Text style={styles.close}>Done</Text>
        </Pressable>
      </View>

      {!index && !failed && (
        <View style={styles.center}>
          <ActivityIndicator />
          <Text style={styles.muted}>Loading airports…</Text>
        </View>
      )}
      {failed && <Text style={[styles.muted, styles.pad]}>Airports are not available yet. Open the map once with signal.</Text>}
      {index && query.trim() !== '' && results.length === 0 && (
        <Text style={[styles.muted, styles.pad]}>No airport matches “{query.trim()}”.</Text>
      )}

      <FlatList
        data={results}
        keyExtractor={(a) => `${a.ident}-${a.lon}-${a.lat}`}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <Pressable
            onPress={() => onSelect(item)}
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            accessibilityRole="button"
          >
            <Text style={styles.code}>{item.ident}</Text>
            <View style={styles.rowText}>
              <Text style={styles.name} numberOfLines={1}>
                {item.name}
              </Text>
              <Text style={styles.muted} numberOfLines={1}>
                {[item.iata, KIND_NAMES[item.kind] ?? '', item.elevation != null ? `${item.elevation} ft` : '']
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    width: 380,
    maxWidth: '96%',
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
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#d6dbe1',
  },
  input: {
    flex: 1,
    fontSize: 17,
    color: '#1a1f26',
    backgroundColor: '#eef1f4',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  close: { fontSize: 16, fontWeight: '600', color: '#208AEF' },
  center: { alignItems: 'center', gap: 8, padding: 16 },
  pad: { padding: 16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#eef1f4',
  },
  rowPressed: { backgroundColor: '#eef1f4' },
  code: { width: 56, fontSize: 16, fontWeight: '700', color: '#1f5fa8' },
  rowText: { flex: 1 },
  name: { fontSize: 16, color: '#1a1f26' },
  muted: { fontSize: 13, color: '#5b6573' },
});
