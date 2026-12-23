import { useNavigation, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform } from 'react-native';

import { useAuth } from '@/modules/auth/AuthContext';
import { ApiError, errorText } from '@/modules/core/api';
import { Banner, Body, Button, Card, Chip, ErrorText, Field, Heading, Row, Screen, SelectField } from '@/modules/ui';

import { createEndorsement, endorsementAccess, isoDay, longToday, rememberCert, schoolPeople } from './api';
import { SignatureField } from './SignatureField';
import { CertFields, MySignerFields, useMySigner } from './SignerFields';
import {
  DATE_FIELDS,
  DEFAULT_TODAY_FIELDS,
  ENDORSEMENT_CATEGORIES,
  ENDORSEMENT_TEMPLATES,
  FIELD_LABELS,
  FIELD_OPTIONS,
  FIELD_PLACEHOLDERS,
  fillStatement,
  ISSUER_NOTES,
  OPTIONAL_FIELDS,
  type EndorsementTemplate,
} from './templates';
import type { NewEndorsement, Person } from './types';

const CUSTOM: EndorsementTemplate = {
  code: 'CUSTOM',
  title: 'Custom endorsement',
  far: '',
  category: 'Custom',
  status: 'custom',
  issuer: 'instructor',
  fields: [],
  text: '',
  custom: true,
  note: 'Custom endorsement: you are responsible for the wording and the FAR reference. Check them against current FAA guidance (AC 61-65) before signing.',
};
const CUSTOM_START = 'I certify that ';

const TEMPLATE_GROUPS = [
  { title: 'Not in the list?', options: [{ value: CUSTOM.code, label: CUSTOM.title, detail: 'Write your own wording and FAR reference' }] },
  ...ENDORSEMENT_CATEGORIES.map((cat) => ({
    title: cat,
    options: ENDORSEMENT_TEMPLATES.filter((t) => t.category === cat).map((t) => ({ value: t.code, label: `${t.code} · ${t.title}`, detail: t.far })),
  })),
];

const same = (a: string, b: string) => {
  const n = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  return n(a) !== '' && n(a) === n(b);
};
const asOptions = (title: string, people: Person[]) => [{ title, options: people.map((p) => ({ value: String(p.id), label: p.name })) }];

/**
 * Request an endorsement, or give one. Same templates, wording and rules as the website's wizard
 * (AddEndorsementWizard.jsx), on one page:
 *  - everyone can request one for themselves: sent to an instructor of their school, or signed now
 *    by an instructor who is with them;
 *  - people the server lets sign can also issue one to a pilot, with their own signature or for a
 *    guest instructor. Nobody can sign their own.
 */
export default function EndorsementFormScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const { user } = useAuth();
  const hasSchool = !!user?.organization_id;
  const me = user?.name ?? '';

  const [canSign, setCanSign] = useState<boolean | null>(null);
  const [giving, setGiving] = useState(false);
  const [inPerson, setInPerson] = useState(!hasSchool); // requests go to a school's instructors
  const [guestSigns, setGuestSigns] = useState(false);
  const [people, setPeople] = useState<{ pilots: Person[]; instructors: Person[] }>({ pilots: [], instructors: [] });
  const [peopleError, setPeopleError] = useState<string | null>(null);

  const [code, setCode] = useState<string | null>(null);
  const [custom, setCustom] = useState({ title: '', far: '', text: CUSTOM_START });
  const [values, setValues] = useState<Record<string, string>>({});
  const [pilotId, setPilotId] = useState<number | null>(null);
  const [pilotName, setPilotName] = useState('');
  const [instructorId, setInstructorId] = useState<number | null>(null);
  const [guest, setGuest] = useState({ name: '', cert: '', exp: '', signature: null as string | null });
  const mine = useMySigner();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void endorsementAccess().then((a) => setCanSign(!!a?.can_sign));
  }, []);

  useEffect(() => {
    if (!hasSchool || canSign === null) return;
    schoolPeople(canSign).then(setPeople, (e) => setPeopleError(errorText(e)));
  }, [hasSchool, canSign]);

  useEffect(() => {
    navigation.setOptions({ title: giving ? 'Give endorsement' : 'Request endorsement' });
  }, [giving, navigation]);

  const template = useMemo(() => {
    if (code === CUSTOM.code) return { ...CUSTOM, title: custom.title.trim() || CUSTOM.title, far: custom.far.trim(), text: custom.text };
    return ENDORSEMENT_TEMPLATES.find((t) => t.code === code) ?? null;
  }, [code, custom]);

  const chooseTemplate = (v: string | null) => {
    setCode(v);
    const t = ENDORSEMENT_TEMPLATES.find((x) => x.code === v);
    if (!t) return;
    setValues((now) => {
      const next = { ...now };
      for (const f of DEFAULT_TODAY_FIELDS) if (t.fields.includes(f) && !next[f]) next[f] = isoDay(new Date());
      return next;
    });
  };

  const student = giving ? pilotName.trim() : me;
  const fields = template ? template.fields.filter((f) => f !== 'student') : [];
  /** Someone other than the signed-in user signs on this phone. */
  const guestFlow = giving ? guestSigns : inPerson;
  const signing = giving || inPerson;
  const today = longToday();
  const statement = template ? fillStatement(template.text, { ...values, student, date: today }) : '';

  /** The first thing still missing, or null when it can be sent. */
  const missing = (): string | null => {
    if (!template) return 'Choose an endorsement.';
    if (!student) return 'Choose the pilot, or type their name.';
    if (template.custom) {
      if (!custom.title.trim()) return 'Enter a title for the endorsement.';
      if (!custom.text.trim() || custom.text.trim() === CUSTOM_START.trim()) return 'Write the endorsement text.';
    }
    for (const f of fields) {
      const v = (values[f] ?? '').trim();
      if (!v && !OPTIONAL_FIELDS.has(f)) return `Fill in: ${FIELD_LABELS[f] ?? f}.`;
      if (v && DATE_FIELDS.has(f) && !(/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(new Date(`${v}T12:00:00`).getTime()))) {
        return `${FIELD_LABELS[f] ?? f}: use YYYY-MM-DD.`;
      }
    }
    if (!signing) return instructorId ? null : 'Choose the instructor to send this to.';
    if (guestFlow) {
      if (!guest.name.trim()) return 'Enter the instructor’s name.';
      if (same(guest.name, student)) return 'The pilot can’t sign their own endorsement.';
      if (!guest.cert.trim() || !guest.exp.trim()) return 'Enter the instructor’s certificate number and expiration.';
      return guest.signature ? null : 'The instructor still needs to sign.';
    }
    if (!mine.signer.cert || !mine.signer.exp) return 'Enter your certificate number and expiration.';
    return mine.signer.signature ? null : 'Add your signature.';
  };

  const send = async () => {
    if (!template) return;
    const base = {
      code: template.code,
      title: template.title,
      far: template.far || null,
      category: template.category,
      status_level: template.custom ? null : template.status,
      is_custom: !!template.custom,
      text: statement, // the exact wording shown here; later template changes never alter it
      values: { ...values, student },
      date: today,
      pilotId: giving ? pilotId : (user?.id ?? null),
      pilotName: student,
    };
    const body: NewEndorsement = !signing
      ? { ...base, status: 'pending', requestedInstructorId: instructorId! }
      : guestFlow
        ? { ...base, status: 'signed', guestSigner: true, instructorName: guest.name.trim(), instructorCert: guest.cert.trim(), instructorExp: guest.exp.trim(), signature: guest.signature! }
        : { ...base, status: 'signed', guestSigner: false, instructorName: me, instructorCert: mine.signer.cert, instructorExp: mine.signer.exp, signature: mine.signer.signature! };
    setSaving(true);
    try {
      await createEndorsement(body);
      if (signing && !guestFlow) await rememberCert({ cert: mine.signer.cert, exp: mine.signer.exp });
      router.back();
    } catch (e) {
      setError(
        e instanceof ApiError && e.timedOut
          ? 'The server didn’t answer in time. It may still have been saved: check your endorsements before sending again.'
          : errorText(e),
      );
    } finally {
      setSaving(false);
    }
  };

  const submit = () => {
    const problem = missing();
    setError(problem);
    if (problem) return;
    if (!signing) {
      void send();
      return;
    }
    Alert.alert('Sign this endorsement?', `${template?.title}\nFor ${student}\n\nOnce signed, it can’t be changed.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign', onPress: () => void send() },
    ]);
  };

  const switchTo = (give: boolean) => {
    setGiving(give);
    setError(null);
  };
  const setValue = (f: string) => (v: string) => setValues((now) => ({ ...now, [f]: v }));

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={60}>
      <Screen edgeToEdge actions={<Button title={signing ? 'Sign and save' : 'Send request'} onPress={submit} loading={saving} />}>
        {canSign ? (
          <Row>
            <Chip label="Request for myself" selected={!giving} onPress={() => switchTo(false)} />
            <Chip label="Give to a pilot" selected={giving} onPress={() => switchTo(true)} />
          </Row>
        ) : null}

        <SelectField label="Endorsement" value={code} groups={TEMPLATE_GROUPS} onChange={chooseTemplate} placeholder="Choose an endorsement…" searchPlaceholder="Search code, title or FAR" />
        {template && ISSUER_NOTES[template.issuer] ? <Banner>{ISSUER_NOTES[template.issuer]}</Banner> : null}
        {template?.note ? <Banner tone="info">{template.note}</Banner> : null}

        {giving ? (
          <>
            <Heading>Pilot</Heading>
            {hasSchool ? (
              <SelectField
                label="Pilot at your school"
                value={pilotId === null ? null : String(pilotId)}
                groups={asOptions('Pilots', people.pilots.filter((p) => p.id !== user?.id))}
                noneLabel="Not in the list"
                emptyText="No pilots to show."
                searchPlaceholder="Search pilots"
                onChange={(v) => {
                  const p = people.pilots.find((x) => String(x.id) === v);
                  setPilotId(p?.id ?? null);
                  setPilotName(p?.name ?? '');
                }}
              />
            ) : null}
            {pilotId === null ? (
              <Field label={hasSchool ? 'Or type a pilot outside this school' : 'Pilot name'} value={pilotName} onChangeText={setPilotName} autoCapitalize="words" hint="It won't appear in their account. Export or print it for them." />
            ) : null}
          </>
        ) : null}

        {template ? (
          <>
            {fields.length > 0 || template.custom ? <Heading>Details</Heading> : null}
            {template.custom ? (
              <>
                <Field label="Endorsement title" value={custom.title} onChangeText={(v) => setCustom((x) => ({ ...x, title: v }))} placeholder="e.g. Flight review sign-off" maxLength={255} />
                <Field label="FAR reference (optional)" value={custom.far} onChangeText={(v) => setCustom((x) => ({ ...x, far: v }))} placeholder="e.g. 14 CFR §61.109(a)" maxLength={255} />
                <Field label="Endorsement text" value={custom.text} onChangeText={(v) => setCustom((x) => ({ ...x, text: v }))} multiline style={{ minHeight: 130, paddingTop: 12, textAlignVertical: 'top' }} maxLength={10000} />
              </>
            ) : null}
            {fields.map((f) =>
              FIELD_OPTIONS[f] ? (
                <SelectField key={f} label={FIELD_LABELS[f] ?? f} value={values[f] ?? null} groups={[{ title: 'Choose one', options: FIELD_OPTIONS[f].map((o) => ({ value: o, label: o })) }]} onChange={(v) => setValue(f)(v ?? '')} />
              ) : (
                <Field
                  key={f}
                  label={FIELD_LABELS[f] ?? f}
                  value={values[f] ?? ''}
                  onChangeText={setValue(f)}
                  placeholder={DATE_FIELDS.has(f) ? 'YYYY-MM-DD' : FIELD_PLACEHOLDERS[f]}
                  keyboardType={DATE_FIELDS.has(f) ? 'numbers-and-punctuation' : 'default'}
                />
              ),
            )}

            <Heading>How it will read</Heading>
            <Card>
              <Body style={{ fontWeight: '700' }}>{template.title}</Body>
              {template.far ? <Body muted>{template.far}</Body> : null}
              <Body>{statement}</Body>
            </Card>
          </>
        ) : null}

        <Heading>{giving ? 'Who signs' : 'How to get it signed'}</Heading>
        {giving ? (
          <Row>
            <Chip label="I sign" selected={!guestSigns} onPress={() => setGuestSigns(false)} />
            <Chip label="Guest instructor" selected={guestSigns} onPress={() => setGuestSigns(true)} />
          </Row>
        ) : (
          <Row>
            {hasSchool ? <Chip label="Send to instructor" selected={!inPerson} onPress={() => setInPerson(false)} /> : null}
            <Chip label="Instructor signs now" selected={inPerson} onPress={() => setInPerson(true)} />
          </Row>
        )}

        {!signing ? (
          <>
            <SelectField
              label="Send request to"
              value={instructorId === null ? null : String(instructorId)}
              groups={asOptions('Instructors at your school', people.instructors.filter((p) => p.id !== user?.id))}
              emptyText="No other instructors found at your school."
              searchPlaceholder="Search instructors"
              onChange={(v) => setInstructorId(v ? Number(v) : null)}
            />
            <Body muted>They will see it under Requests. If your instructor is with you now, choose “Instructor signs now”.</Body>
          </>
        ) : guestFlow ? (
          <>
            <Field label="Instructor name" value={guest.name} onChangeText={(v) => setGuest((g) => ({ ...g, name: v }))} autoCapitalize="words" maxLength={255} />
            <CertFields cert={guest.cert} exp={guest.exp} onCert={(v) => setGuest((g) => ({ ...g, cert: v }))} onExp={(v) => setGuest((g) => ({ ...g, exp: v }))} />
            <SignatureField label="Instructor signature" value={guest.signature} onChange={(png) => setGuest((g) => ({ ...g, signature: png }))} />
          </>
        ) : (
          <MySignerFields s={mine} />
        )}
        {peopleError && (giving || !inPerson) ? <Body muted>Could not load the people at your school. {peopleError}</Body> : null}
        <ErrorText>{error}</ErrorText>
      </Screen>
    </KeyboardAvoidingView>
  );
}
