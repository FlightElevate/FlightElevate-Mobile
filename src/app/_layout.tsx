import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';

import { AuthProvider, useAuth } from '@/modules/auth/AuthContext';

SplashScreen.preventAutoHideAsync();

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
        <Stack.Screen name="log-flight" options={{ presentation: 'modal', headerShown: true, title: 'Log a flight' }} />
        <Stack.Screen name="aircraft-edit" options={{ presentation: 'modal', headerShown: true, title: 'Aircraft' }} />
        <Stack.Screen name="plans" options={{ presentation: 'modal', headerShown: true, title: 'Plans' }} />
        <Stack.Screen name="settings" options={{ presentation: 'modal', headerShown: true, title: 'Settings' }} />
        <Stack.Screen name="endorsements" options={{ headerShown: true, title: 'Endorsements' }} />
        <Stack.Screen name="endorsement" options={{ headerShown: true, title: 'Endorsement' }} />
      </Stack.Protected>
    </Stack>
  );
}
