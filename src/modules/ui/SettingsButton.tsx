import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Platform, Pressable, Text } from 'react-native';

import { useColors } from './colors';

/** Gear at the top right of the main screens: opens Settings (account, plan, sign out). */
export function SettingsButton() {
  const router = useRouter();
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Settings"
      hitSlop={12}
      onPress={() => router.push('/settings')}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, padding: 6 })}>
      {Platform.OS === 'ios' ? (
        <SymbolView name="gearshape.fill" size={26} tintColor={c.muted} />
      ) : (
        <Text style={{ fontSize: 15, fontWeight: '600', color: c.accent }}>Settings</Text>
      )}
    </Pressable>
  );
}
