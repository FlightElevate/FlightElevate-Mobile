import { MAP_TILES_URL } from '@/config';
import { useAuth } from '@/modules/auth/AuthContext';
import { Banner, Body, Card, Screen, SettingsButton, Title } from '@/modules/ui';

/**
 * Maps, behind the same switch as the website (MAP_ALLOWED_USERS -> can_use_map).
 * While maps are in testing nobody has access, so everyone sees "coming soon".
 * The native map (MapLibre with the website's tiles and the backend's airport, TFR and weather
 * data) is the next step; it needs a development build because Expo Go has no map engine.
 */
export default function MapScreen() {
  const { user } = useAuth();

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

  return (
    <Screen>
      <Title right={<SettingsButton />}>Map</Title>
      <Banner tone="info">You have early access. The map screen is being built.</Banner>
      <Body muted>Tiles: {MAP_TILES_URL}</Body>
    </Screen>
  );
}
