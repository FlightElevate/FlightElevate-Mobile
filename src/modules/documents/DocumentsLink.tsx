import { useRouter } from 'expo-router';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { Card, useColors } from '@/modules/ui';

/** Opens My Documents from the Dashboard. Phone and tablet only: the files live on the device. */
export function DocumentsLink() {
  const router = useRouter();
  const c = useColors();
  if (Platform.OS === 'web') return null;
  return (
    <Pressable accessibilityRole="button" onPress={() => router.push('/documents')} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
      <Card style={styles.card}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: c.text }]}>My Documents</Text>
          <Text style={[styles.detail, { color: c.muted }]}>Copies of your certificates, kept on this device</Text>
        </View>
        <Text style={[styles.chevron, { color: c.muted }]}>›</Text>
      </Card>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center' },
  title: { fontSize: 17, fontWeight: '700' },
  detail: { fontSize: 13 },
  chevron: { fontSize: 24 },
});
