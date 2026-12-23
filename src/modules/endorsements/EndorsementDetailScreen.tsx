import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Image } from 'react-native';

import { errorText } from '@/modules/core/api';
import { Banner, Body, Button, Card, ErrorText, Heading, Screen, Title } from '@/modules/ui';

import { cachedEndorsement, declineRequest, endorsementDate, longToday, rememberCert, signRequest } from './api';
import { MySignerFields, useMySigner } from './SignerFields';
import type { Endorsement, EndorsementView } from './types';

/** One endorsement, as signed: full wording, instructor, certificate and signature. Works offline.
 *  A request sent to you can be signed or declined here. */
export default function EndorsementDetailScreen() {
  const { id, view } = useLocalSearchParams<{ id: string; view?: EndorsementView }>();
  const [e, setE] = useState<Endorsement | null>(null);

  useEffect(() => {
    void (async () => setE(await cachedEndorsement(Number(id), view)))();
  }, [id, view]);

  if (!e) {
    return (
      <Screen>
        <Body muted>Endorsement not found on this phone.</Body>
      </Screen>
    );
  }

  return (
    <Screen>
      <Title>{e.title}</Title>
      {e.far ? <Body muted>{e.far}</Body> : null}
      {view && view !== 'received' ? <Body muted>For {e.pilotName}</Body> : null}
      {e.status === 'pending' && view !== 'requests' ? <Banner>Requested{e.requestedInstructorName ? ` from ${e.requestedInstructorName}` : ''}. Not signed yet.</Banner> : null}
      {e.status === 'declined' ? <Banner>Declined by the instructor.</Banner> : null}

      <Card>
        <Body>{e.text}</Body>
      </Card>

      {e.status === 'signed' ? (
        <>
          <Heading>Signed</Heading>
          <Card>
            {e.signature ? (
              <Image source={{ uri: e.signature }} style={{ height: 80, width: '100%', backgroundColor: '#fff', borderRadius: 8 }} resizeMode="contain" accessibilityLabel="Instructor signature" />
            ) : null}
            <Body style={{ fontWeight: '700' }}>{e.instructorName}</Body>
            {e.instructorCert ? <Body muted>Certificate {e.instructorCert}{e.instructorExp ? ` · Exp ${e.instructorExp}` : ''}</Body> : null}
            <Body muted>{endorsementDate(e)}</Body>
            {e.orgName ? <Body muted>{e.orgName}</Body> : null}
            {e.guestSigner ? <Body muted>Signed in person</Body> : null}
          </Card>
        </>
      ) : null}

      {view === 'requests' && e.status === 'pending' ? <AnswerRequest e={e} /> : null}
    </Screen>
  );
}

/** For the instructor the request was sent to. */
function AnswerRequest({ e }: { e: Endorsement }) {
  const router = useRouter();
  const mine = useMySigner();
  const [busy, setBusy] = useState<'sign' | 'decline' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (kind: 'sign' | 'decline') => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'decline') await declineRequest(e.id);
      else {
        const { cert, exp, signature } = mine.signer;
        await signRequest(e.id, { instructorCert: cert, instructorExp: exp, signature: signature!, date: longToday() });
        await rememberCert({ cert, exp });
      }
      router.back();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const sign = () => {
    const { cert, exp, signature } = mine.signer;
    if (!signature || !cert || !exp) {
      setError(!signature ? 'Add your signature.' : 'Enter your certificate number and expiration.');
      return;
    }
    Alert.alert('Sign this endorsement?', `${e.title}\nFor ${e.pilotName}\n\nOnce signed, it can’t be changed.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign', onPress: () => void run('sign') },
    ]);
  };
  const decline = () =>
    Alert.alert('Decline this request?', `${e.pilotName} will see it as declined.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Decline', style: 'destructive', onPress: () => void run('decline') },
    ]);

  return (
    <>
      <Banner tone="info">{`${e.pilotName ?? 'A pilot'} asked you to sign this endorsement. Check the wording first.`}</Banner>
      <MySignerFields s={mine} />
      <ErrorText>{error}</ErrorText>
      <Button title="Sign endorsement" onPress={sign} loading={busy === 'sign'} disabled={busy !== null} />
      <Button title="Decline" variant="danger" onPress={decline} loading={busy === 'decline'} disabled={busy !== null} />
    </>
  );
}
