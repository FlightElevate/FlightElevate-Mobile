import { TabList, TabSlot, TabTrigger, Tabs, type TabTriggerSlotProps } from 'expo-router/ui';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { Platform, Pressable, StyleSheet, Text, View, type PressableProps } from 'react-native';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useColors } from './colors';

/**
 * Our own bottom tab bar, used where the system tab bar would not sit at the bottom:
 * iPad (iPadOS puts its tab bar at the top) and the web preview. iPhone and Android use the
 * native tab bar (AppTabs.tsx). Same five tabs everywhere.
 */
const TABS = [
  { name: 'index', href: '/', label: 'Dashboard', sf: 'chart.bar.fill' },
  { name: 'logbook', href: '/logbook', label: 'Logbook', sf: 'book.fill' },
  { name: 'aircraft', href: '/aircraft', label: 'Aircraft', sf: 'airplane' },
  { name: 'map', href: '/map', label: 'Map', sf: 'map.fill' },
  { name: 'downloads', href: '/downloads', label: 'Downloads', sf: 'arrow.down.circle.fill' },
] as const;

export default function BottomTabBar() {
  const c = useColors();
  const { bottom } = useSafeAreaInsets();
  return (
    <Tabs style={{ flex: 1, paddingBottom: bottom }}>
      <TabSlot style={{ flex: 1 }} />
      <TabList style={[styles.bar, { backgroundColor: c.card, borderTopColor: c.border }]}>
        {TABS.map((t) => (
          <TabTrigger key={t.name} name={t.name} href={t.href} asChild>
            <TabButton icon={t.sf}>{t.label}</TabButton>
          </TabTrigger>
        ))}
      </TabList>
    </Tabs>
  );
}

function TabButton({ children, isFocused, icon, ...props }: TabTriggerSlotProps & { icon: SymbolViewProps['name'] }) {
  const c = useColors();
  return (
    <Pressable {...(props as PressableProps)} style={styles.button}>
      <View style={[styles.pill, isFocused ? { backgroundColor: c.chip } : null]}>
        {Platform.OS === 'ios' ? <SymbolView name={icon} size={24} tintColor={isFocused ? c.accent : c.muted} /> : null}
        <Text style={[styles.label, { color: isFocused ? c.accent : c.muted }]}>{children}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 6, paddingHorizontal: 8 },
  button: { flex: 1, alignItems: 'center' },
  pill: { paddingHorizontal: 18, paddingVertical: 6, borderRadius: 16, alignItems: 'center', gap: 2 },
  label: { fontSize: 14, fontWeight: '600' },
});
