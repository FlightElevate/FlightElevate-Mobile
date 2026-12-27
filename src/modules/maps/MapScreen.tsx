import { Platform } from 'react-native';

import { useAuth } from '@/modules/auth/AuthContext';
import { Body, Card, Screen, SettingsButton, Title } from '@/modules/ui';
import { useMapCountries } from './countries';
import NativeMap from './NativeMap';

/**
 * Maps, behind the same switch as the website (MAP_ALLOWED_USERS -> can_use_map).
 * Users without access see "coming soon". Users with access get the MapLibre map with the
 * website's world basemap and FAA sectional charts from R2 (see mapStyle.ts).
 * Needs a development build (`npx expo run:ios`); Expo Go has no map engine.
 */
export default function MapScreen() {
  const { user } = useAuth();
  // Whose data to load: a different choice starts a new map, like the website.
  const { key } = useMapCountries(user?.map_countries);

  if (!user?.can_use_map) {
    return (
      <Screen>
        <Title right={<SettingsButton />}>Map</Title>
        <Card>
          <Body style={{ fontWeight: '700' }}>Coming soon</Body>
          <Body muted>Sectional charts, airports, weather and TFRs for your flights.</Body>
        </Card>
      </Screen>
    );
  }

  if (Platform.OS === 'web') {
    return (
      <Screen>
        <Title right={<SettingsButton />}>Map</Title>
        <NativeMap />
      </Screen>
    );
  }

  return key ? <NativeMap key={key} /> : null;
}
