import { Body, Card } from '@/modules/ui';

/** MapLibre's native map does not run in a browser; the website has its own map at /map. */
export default function NativeMap() {
  return (
    <Card>
      <Body style={{ fontWeight: '700' }}>Map is in the iPhone and Android app</Body>
      <Body muted>On a computer, open the map on the FlightElevate website.</Body>
    </Card>
  );
}
