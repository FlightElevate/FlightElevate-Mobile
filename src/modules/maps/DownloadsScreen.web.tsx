import { Body, Card, Screen, SettingsButton, Title } from '@/modules/ui';

/** Offline downloads are saved on a phone or tablet; a browser has nowhere to keep them. */
export default function DownloadsScreen() {
  return (
    <Screen>
      <Title right={<SettingsButton />}>Downloads</Title>
      <Card>
        <Body style={{ fontWeight: '700' }}>Downloads are in the iPhone, iPad and Android app</Body>
        <Body muted>Download sectional charts there to fly without signal.</Body>
      </Card>
    </Screen>
  );
}
