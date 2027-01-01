import type { File } from 'expo-file-system';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';

import { useAuth } from '@/modules/auth/AuthContext';
import { Body, Button, Card, Chip, ErrorText, Field, Heading, Row, Screen, SelectField } from '@/modules/ui';

import { computedExpiry, DOCUMENT_KINDS, kindFor, MEDICAL_CLASSES, parseDate } from './kinds';
import { listDocuments, pickFile, pickPhoto, saveDocument } from './store';
import type { DocumentFields, PersonalDocument } from './types';

const KINDS = [{ title: 'Document', options: DOCUMENT_KINDS.map((k) => ({ value: k.key, label: k.title })) }];

const EMPTY = { kind: 'pilot_certificate', title: '', notes: '', expiry_date: '', base_date: '', medical_class: '', exam_date: '', date_of_birth: '' };
type Form = typeof EMPTY;

const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.');
const text = (v: string) => v.trim() || null;

/** Add or edit one of the pilot's own documents. Everything stays on this phone. */
export default function DocumentFormScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const { user } = useAuth();
  const userId = user?.id;
  const { id } = useLocalSearchParams<{ id?: string }>();

  const [form, setForm] = useState<Form>(EMPTY);
  const [old, setOld] = useState<PersonalDocument | null>(null);
  const [picked, setPicked] = useState<File | null>(null);
  const [removeFile, setRemoveFile] = useState(false);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof Form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    navigation.setOptions({ title: id ? 'Edit document' : 'Add document' });
    if (!userId) return;
    void (async () => {
      try {
        const list = await listDocuments(userId);
        const doc = id ? list.find((d) => d.id === id) : undefined;
        if (id && !doc) throw new Error('This document is no longer on this phone.');
        if (doc) {
          setOld(doc);
          setForm(Object.fromEntries(Object.keys(EMPTY).map((k) => [k, doc[k as keyof Form] ?? ''])) as Form);
        } else {
          // Typed once: the next medical starts with the same date of birth.
          const born = list.find((d) => d.date_of_birth)?.date_of_birth;
          if (born) setForm((f) => ({ ...f, date_of_birth: born }));
        }
        setReady(true);
      } catch (e) {
        setError(message(e));
      }
    })();
  }, [id, userId, navigation]);

  const kind = kindFor(form.kind);
  const expiry = computedExpiry(form);
  const hasFile = !!picked || (!!old?.file && !removeFile);

  /** A name that was only the old type's name follows the new type. */
  const changeKind = (v: string) => setForm((f) => ({ ...f, kind: v, title: f.title === kindFor(f.kind).title ? '' : f.title }));

  const choose = async (pick: () => Promise<File | null>) => {
    setError(null);
    try {
      const file = await pick();
      if (file) {
        setPicked(file);
        setRemoveFile(false);
      }
    } catch (e) {
      setError(message(e));
    }
  };

  /** Only the dates this kind uses are checked and saved. */
  const fields = (): DocumentFields => {
    const date = (k: 'expiry_date' | 'base_date' | 'exam_date' | 'date_of_birth', label: string) => {
      const value = text(form[k]);
      if (value && !parseDate(value)) throw new Error(`${label}: enter the date as YYYY-MM-DD.`);
      return value;
    };
    const medical = kind.expiry === 'medical';
    const exam_date = medical ? date('exam_date', 'Exam date') : null;
    const medical_class = medical ? text(form.medical_class) : null;
    if (exam_date && !medical_class) throw new Error('Choose the medical class.');
    if (medical_class && !exam_date) throw new Error('Enter the exam date.');
    const out = {
      kind: kind.key,
      title: text(form.title) ?? kind.title,
      notes: text(form.notes),
      base_date: kind.expiry === 'months' ? date('base_date', kind.dateLabel ?? 'Date') : null,
      medical_class,
      exam_date,
      date_of_birth: medical ? date('date_of_birth', 'Date of birth') : null,
    };
    return { ...out, expiry_date: kind.expiry === 'manual' ? date('expiry_date', 'Expiry date') : (computedExpiry(out)?.date ?? null) };
  };

  const save = async () => {
    if (!userId) return;
    setSaving(true);
    setError(null);
    try {
      await saveDocument(userId, fields(), { id, picked, removeFile });
      router.back();
    } catch (e) {
      setError(message(e));
    } finally {
      setSaving(false);
    }
  };

  const dateField = (k: keyof Form, label: string) => (
    <Field label={label} value={form[k]} onChangeText={set(k)} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" maxLength={10} />
  );

  return (
    <Screen edgeToEdge actions={<Button title="Save" onPress={() => void save()} loading={saving} disabled={!ready} />}>
      <SelectField label="Type" value={form.kind} groups={KINDS} onChange={(v) => v && changeKind(v)} />
      {kind.hint ? <Body muted>{kind.hint}</Body> : null}
      <Field label="Name" value={form.title} onChangeText={set('title')} placeholder={kind.title} maxLength={100} />

      {kind.expiry === 'manual' ? dateField('expiry_date', 'Expiry date (optional)') : null}
      {kind.expiry === 'months' ? dateField('base_date', `${kind.dateLabel} (optional)`) : null}
      {kind.expiry === 'medical' ? (
        <>
          <Row>
            {MEDICAL_CLASSES.map((m) => (
              <Chip key={m} label={m} selected={form.medical_class === m} onPress={() => set('medical_class')(form.medical_class === m ? '' : m)} />
            ))}
          </Row>
          <Row>
            {dateField('exam_date', 'Exam date')}
            {dateField('date_of_birth', 'Date of birth')}
          </Row>
        </>
      ) : null}
      {expiry ? (
        <Card>
          {expiry.lines.map((line) => (
            <Body key={line}>{line}</Body>
          ))}
        </Card>
      ) : null}

      <Heading>File</Heading>
      <Body muted>{picked ? 'New file chosen. Tap Save to keep it.' : hasFile ? 'A file is saved with this document.' : 'PDF, photo or Word document, up to 20 MB.'}</Body>
      <Row>
        <Button size="small" variant="secondary" title="Choose file" onPress={() => void choose(pickFile)} />
        <Button size="small" variant="secondary" title="Choose photo" onPress={() => void choose(pickPhoto)} />
        {hasFile ? (
          <Button
            size="small"
            variant="danger"
            title="Remove file"
            onPress={() => {
              if (picked) setPicked(null);
              else setRemoveFile(true);
            }}
          />
        ) : null}
      </Row>

      <Field label="Notes (optional)" value={form.notes} onChangeText={set('notes')} placeholder="Certificate number, ratings" multiline maxLength={500} style={{ minHeight: 90, paddingTop: 12 }} />
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
