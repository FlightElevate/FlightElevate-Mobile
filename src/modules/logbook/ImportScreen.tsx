import type { File } from 'expo-file-system';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { useAuth } from '@/modules/auth/AuthContext';
import { ApiError, errorText } from '@/modules/core/api';
import { useOnline } from '@/modules/core/useOnline';
import { Banner, Body, Button, Card, ErrorText, Screen, SelectField } from '@/modules/ui';

import { IMPORT_SOURCES, pickLogbookFile, resultFromError, sendLogbookFile, type ImportResult } from './importFile';

/**
 * Import a file exported from another logbook app. Step 1: choose a file and preview it (nothing is
 * saved). Step 2: import it as drafts, which the pilot then checks and confirms on the Logbook.
 */
export default function ImportScreen() {
  const router = useRouter();
  const online = useOnline();
  const { user } = useAuth();
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The server refuses imports from school Admin accounts, so say so before a file is chosen.
  const isAdmin = (user?.roles ?? []).includes('Admin');

  const fail = (e: unknown) => setError(e instanceof ApiError ? errorText(e) : e instanceof Error ? e.message : errorText(e));

  const choose = async () => {
    setError(null);
    try {
      const f = await pickLogbookFile();
      if (!f) return;
      setFile(f);
      setPreview(null);
    } catch (e) {
      fail(e);
    }
  };

  const runPreview = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      setPreview(await sendLogbookFile(file, source, true));
    } catch (e) {
      setPreview(resultFromError(e));
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const runImport = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const n = (await sendLogbookFile(file, source, false)).drafts_created ?? 0;
      router.back();
      Alert.alert(`${n} ${n === 1 ? 'flight' : 'flights'} imported as drafts`, 'Check and confirm each one on the Logbook. Drafts don\'t count until you confirm them.');
    } catch (e) {
      if (e instanceof ApiError && e.timedOut) {
        // It may still have gone through; importing again would add every flight twice.
        setError('The server is taking too long to answer. The import may still have worked: check the Logbook for drafts before trying again.');
      } else {
        fail(e);
      }
    } finally {
      setBusy(false);
    }
  };

  if (isAdmin) {
    return (
      <Screen edgeToEdge>
        <Banner>
          School Admin accounts can't import a logbook. Sign in with a pilot, student or instructor account to import, or add
          your flights with Log a flight.
        </Banner>
      </Screen>
    );
  }

  const rows = preview?.preview ?? [];
  const flagged = rows.filter((r) => (r.warnings ?? []).length > 0);
  const total = preview?.total_hours != null ? Number(preview.total_hours) : null;
  const plan = preview?.plan;

  return (
    <Screen
      edgeToEdge
      actions={
        preview && rows.length > 0 ? (
          <Button title={`Import ${rows.length} as drafts`} onPress={runImport} loading={busy} disabled={!online} />
        ) : (
          <Button title="Preview" onPress={runPreview} loading={busy} disabled={!file || !online} />
        )
      }>
      <Body>
        Export your logbook from your current app and save the file to Files. Every flight comes in as a draft and doesn't
        count in your totals until you confirm it.
      </Body>
      {!online ? <Banner tone="info">Connect to the internet to import.</Banner> : null}

      <Button title={file ? 'Choose another file' : 'Choose file'} variant="secondary" onPress={choose} disabled={busy} />
      {file ? <Body style={{ fontWeight: '700' }}>{file.name}</Body> : null}
      <SelectField
        label="Exported from"
        value={source}
        groups={[{ title: 'Logbook app', options: IMPORT_SOURCES }]}
        placeholder="Detect automatically"
        noneLabel="Detect automatically"
        onChange={(v) => {
          setSource(v);
          setPreview(null);
        }}
      />
      <ErrorText>{error}</ErrorText>

      {preview ? (
        <Card>
          <Body style={{ fontWeight: '700' }}>Found {preview.rows_found ?? 0} flights</Body>
          <Body>
            {rows.length} will be imported as drafts{total != null && Number.isFinite(total) ? ` (${total.toFixed(1)} hours)` : ''}
            {preview.skipped?.length ? `, ${preview.skipped.length} skipped` : ''}
            {flagged.length ? `, ${flagged.length} need a closer look` : ''}.
          </Body>
          {preview.possible_duplicates ? (
            <Body muted>{preview.possible_duplicates} may already be in your logbook. You choose to keep, merge or discard each one.</Body>
          ) : null}
          {plan?.is_personal && !plan.plan && !plan.free_access ? (
            <Body muted>
              Your free logbook covers {plan.free_logbook_hours} hours and you have {plan.logged_hours ?? 0} confirmed. Importing drafts is
              free; confirming flights past the free hours needs a Logbook plan.
            </Body>
          ) : null}
          {preview.unmapped_columns?.length ? <Body muted>Columns not imported: {preview.unmapped_columns.join(', ')}</Body> : null}
          {(preview.skipped ?? []).slice(0, 10).map((s) => (
            <Body key={`s${s.line}`} muted>
              Line {s.line}: {s.reason}
            </Body>
          ))}
          {flagged.slice(0, 15).map((r) => (
            <Body key={`w${r.line}`} muted>
              Line {r.line} ({r.fields?.flight_date || 'no date'}): {(r.warnings ?? []).map((w) => w.message).filter(Boolean).join(' ')}
            </Body>
          ))}
          {flagged.length > 15 ? <Body muted>…and {flagged.length - 15} more</Body> : null}
          {preview.errors?.length ? <ErrorText>{preview.errors.join(' ')}</ErrorText> : null}
        </Card>
      ) : null}
    </Screen>
  );
}
