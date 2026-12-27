// Settings: which countries' map data is on, and (development builds only) the testing switch.
import { useAuth } from '@/modules/auth/AuthContext';
import { Body, Card, Chip, Heading, Row } from '@/modules/ui';

import { canTestCountries, countriesText, countryName, EVERYWHERE, MAP_COUNTRIES, setTestCountries, useMapCountries } from './countries';

export default function MapDataCard() {
  const { user } = useAuth();
  const { key, testing } = useMapCountries(user?.map_countries);
  const toggle = (code: string) => {
    const list = (testing ?? []).filter((c) => c !== EVERYWHERE);
    setTestCountries(list.includes(code) ? list.filter((c) => c !== code) : [...list, code]);
  };
  return (
    <>
      <Heading>Map data</Heading>
      <Card>
        <Body style={{ fontWeight: '700' }}>{key ? countriesText(key) || 'All countries' : ' '}</Body>
        <Body muted>Charts, airspace and navaids on your map and in flight planning. Airports are worldwide. Choose your countries on the website, in Settings.</Body>
      </Card>
      {canTestCountries ? (
        <Card>
          <Body style={{ fontWeight: '700' }}>Testing: countries on this device</Body>
          <Body muted>Only in test builds. Your account doesn’t change.</Body>
          <Row style={{ flexWrap: 'wrap' }}>
            <Chip label="My account" selected={!testing} onPress={() => setTestCountries(null)} />
            <Chip label="Everywhere" selected={!!testing?.includes(EVERYWHERE)} onPress={() => setTestCountries([EVERYWHERE])} />
            {MAP_COUNTRIES.map((c) => (
              <Chip key={c} label={countryName(c)} selected={!!testing?.includes(c)} onPress={() => toggle(c)} />
            ))}
          </Row>
        </Card>
      ) : null}
    </>
  );
}
