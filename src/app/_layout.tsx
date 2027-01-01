import { DarkTheme, DefaultTheme, Stack, ThemeProvider, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { Pressable, Text, useColorScheme } from 'react-native';

import { AuthProvider, useAuth } from '@/modules/auth/AuthContext';

SplashScreen.preventAutoHideAsync();

/**
 * Top-left button on the sheets (modal screens): goes back without saving, so a sheet always has
 * a visible way out (swiping it down also works, but isn't obvious, and not on every screen size).
 */
function SheetClose({ label }: { label: 'Cancel' | 'Close' }) {
  const router = useRouter();
  return (
    <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button" accessibilityLabel={label}>
      <Text style={{ fontSize: 17, color: '#208AEF' }}>{label}</Text>
    </Pressable>
  );
}
const cancel = () => <SheetClose label="Cancel" />;
const close = () => <SheetClose label="Close" />;

/** Routes stay thin: each file in src/app only renders a screen from src/modules/<feature>. */
export default function RootLayout() {
  const scheme = useColorScheme();
  return (
    <ThemeProvider value={scheme === 'dark' ? DarkTheme : DefaultTheme}>
      <AuthProvider>
        <RootStack />
      </AuthProvider>
    </ThemeProvider>
  );
}

function RootStack() {
  const { status } = useAuth();

  useEffect(() => {
    if (status !== 'loading') void SplashScreen.hideAsync();
  }, [status]);

  if (status === 'loading') return null;
  const signedIn = status === 'signedIn';

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="login" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="log-flight" options={{ presentation: 'modal', headerShown: true, title: 'Log a flight', headerLeft: cancel }} />
        <Stack.Screen name="aircraft-edit" options={{ presentation: 'modal', headerShown: true, title: 'Aircraft', headerLeft: cancel }} />
        <Stack.Screen name="aircraft-detail" options={{ headerShown: true, title: 'Aircraft', headerBackTitle: 'Aircraft' }} />
        <Stack.Screen name="school-aircraft-edit" options={{ presentation: 'modal', headerShown: true, title: 'Edit aircraft', headerLeft: cancel }} />
        <Stack.Screen name="logbook-import" options={{ presentation: 'modal', headerShown: true, title: 'Import logbook', headerLeft: close }} />
        <Stack.Screen name="plans" options={{ presentation: 'modal', headerShown: true, title: 'Plans', headerLeft: close }} />
        <Stack.Screen name="settings" options={{ presentation: 'modal', headerShown: true, title: 'Settings', headerLeft: close }} />
        <Stack.Screen name="documents" options={{ headerShown: true, title: 'My Documents', headerBackTitle: 'Dashboard' }} />
        <Stack.Screen name="document-edit" options={{ presentation: 'modal', headerShown: true, title: 'Document', headerLeft: cancel }} />
        <Stack.Screen name="endorsements" options={{ headerShown: true, title: 'Endorsements', headerBackTitle: 'Logbook' }} />
        <Stack.Screen name="endorsement-new" options={{ presentation: 'modal', headerShown: true, title: 'Endorsement', headerLeft: cancel }} />
        <Stack.Screen name="endorsement" options={{ headerShown: true, title: 'Endorsement' }} />
      </Stack.Protected>
    </Stack>
  );
}
