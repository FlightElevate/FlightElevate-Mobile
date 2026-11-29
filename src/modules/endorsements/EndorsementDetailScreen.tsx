import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image } from 'react-native';

import { Banner, Body, Card, Heading, Screen, Title } from '@/modules/ui';

import { cachedEndorsement, endorsementDate } from './api';
import type { Endorsement } from './types';

/** One endorsement, as signed: full wording, instructor, certificate and signature. Works offline. */
export default function EndorsementDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [e, setE] = useState<Endorsement | null>(null);

  useEffect(() => {
    void (async () => setE(await cachedEndorsement(Number(id))))();
  }, [id]);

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
      {e.status === 'pending' ? <Banner>Requested{e.requestedInstructorName ? ` from ${e.requestedInstructorName}` : ''}. Not signed yet.</Banner> : null}
      {e.status === 'declined' ? <Banner>Declined by the instructor.</Banner> : null}

      <Card>
        <Body>{e.text}</Body>
      </Card>

      {e.status === 'signed' ? (
        <>
          <Heading>Signed</Heading>
          <Card>
            {e.signature ? (
              <Image source={{ uri: e.signature }} style={{ height: 80, width: '100%' }} resizeMode="contain" accessibilityLabel="Instructor signature" />
            ) : null}
            <Body style={{ fontWeight: '700' }}>{e.instructorName}</Body>
            {e.instructorCert ? <Body muted>Certificate {e.instructorCert}{e.instructorExp ? ` · Exp ${e.instructorExp}` : ''}</Body> : null}
            <Body muted>{endorsementDate(e)}</Body>
            {e.orgName ? <Body muted>{e.orgName}</Body> : null}
            {e.guestSigner ? <Body muted>Signed in person</Body> : null}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}
