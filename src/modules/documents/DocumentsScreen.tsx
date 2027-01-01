import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, Platform, StyleSheet, Text } from 'react-native';

import { useAuth } from '@/modules/auth/AuthContext';
import { Banner, Body, Button, Card, ErrorText, Row, Screen, useColors } from '@/modules/ui';
import type { Palette } from '@/modules/ui/colors';

import { computedExpiry, kindFor, statusOf, type DocumentStatus } from './kinds';
import { clearSharedCopies, exportAll, shareDocument, viewDocument } from './share';
import { deleteDocument, listDocuments } from './store';
import type { PersonalDocument } from './types';

/** Android's cloud backup holds 25 MB for an app and stops altogether above that. */
const ANDROID_BACKUP_BYTES = 25 * 1024 * 1024;

const toneColor = (c: Palette, tone: DocumentStatus['tone']) =>
  ({ none: c.muted, valid: c.success, soon: c.warning, expired: c.danger })[tone];

const order = (d: PersonalDocument) => d.expiry_date ?? '9999';

/** The pilot's own documents, for school members and independent pilots alike. Works offline. */
export default function DocumentsScreen() {
  const router = useRouter();
  const c = useColors();
  const { user } = useAuth();
  const userId = user?.id;
  const [docs, setDocs] = useState<PersonalDocument[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!userId || Platform.OS === 'web') return;
    try {
      const list = await listDocuments(userId);
      setDocs([...list].sort((a, b) => order(a).localeCompare(order(b)) || a.title.localeCompare(b.title)));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Your documents could not be read.');
    }
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  useEffect(() => {
    if (Platform.OS !== 'web') clearSharedCopies();
  }, []);

  if (Platform.OS === 'web' || !userId) {
    return (
      <Screen edgeToEdge>
        <Body muted>My Documents is in the FlightElevate app on your phone or tablet.</Body>
      </Screen>
    );
  }

  const run = async (title: string, action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } catch (e) {
      Alert.alert(title, e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = (doc: PersonalDocument) =>
    Alert.alert(`Delete "${doc.title}"?`, 'It is removed from this phone. FlightElevate has no other copy.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          void run('Could not delete', async () => {
            await deleteDocument(userId, doc.id);
            await load();
          }),
      },
    ]);

  const withFiles = docs?.filter((d) => d.file) ?? [];
  const tooBig = Platform.OS === 'android' && withFiles.reduce((sum, d) => sum + d.file_size, 0) > ANDROID_BACKUP_BYTES;

  return (
    <Screen
      edgeToEdge
      actions={
        <>
          {withFiles.length ? (
            <Button title="Export all" variant="secondary" loading={busy} onPress={() => void run('Export failed', () => exportAll(userId, withFiles))} />
          ) : null}
          <Button title="Add document" disabled={!docs} onPress={() => router.push('/document-edit')} />
        </>
      }>
      <Banner tone="info">These are copies for your own reference. They are not valid certificates: carry your originals when you fly.</Banner>
      <Body muted>
        Kept only on this device, in your account. Your school and FlightElevate can&apos;t see them. If you lose the device or delete the app, they are
        gone unless your device backup has them, so use Export all to keep a second copy.
      </Body>
      {tooBig ? (
        <Banner>Your documents are over 25 MB, the most Android keeps in its cloud backup. Use Export all to save a copy somewhere else.</Banner>
      ) : null}
      <ErrorText>{error}</ErrorText>

      {docs?.length === 0 ? <Body muted>No documents yet. Add your pilot certificate, medical or ID as a PDF or photo.</Body> : null}
      {docs?.map((doc) => {
        const status = statusOf(doc);
        const kind = kindFor(doc.kind);
        // The first line repeats the status above.
        const lines = kind.expiry === 'medical' ? (computedExpiry(doc)?.lines.slice(1) ?? []) : [];
        return (
          <Card key={doc.id}>
            <Text style={[styles.title, { color: c.text }]}>{doc.title}</Text>
            {doc.title !== kind.title && kind.key !== 'custom' ? <Text style={[styles.small, { color: c.muted }]}>{kind.title}</Text> : null}
            <Text style={[styles.status, { color: toneColor(c, status.tone) }]}>{status.label}</Text>
            {lines.map((line) => (
              <Text key={line} style={[styles.small, { color: c.muted }]}>
                {line}
              </Text>
            ))}
            {doc.notes ? <Body muted>{doc.notes}</Body> : null}
            {!doc.file ? <Text style={[styles.small, { color: c.muted }]}>No file added</Text> : null}
            <Row style={{ marginTop: 6 }}>
              {doc.file ? (
                <>
                  <Button size="small" title="View" disabled={busy} onPress={() => void run('Could not open', () => viewDocument(userId, doc))} />
                  <Button size="small" variant="secondary" title="Share" disabled={busy} onPress={() => void run('Could not share', () => shareDocument(userId, doc))} />
                </>
              ) : null}
              <Button size="small" variant="secondary" title="Edit" disabled={busy} onPress={() => router.push({ pathname: '/document-edit', params: { id: doc.id } })} />
              <Button size="small" variant="danger" title="Delete" disabled={busy} onPress={() => confirmDelete(doc)} />
            </Row>
          </Card>
        );
      })}
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 17, fontWeight: '700' },
  status: { fontSize: 15, fontWeight: '600' },
  small: { fontSize: 13 },
});
