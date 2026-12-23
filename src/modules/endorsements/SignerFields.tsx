import { useEffect, useState } from 'react';
import { Image, StyleSheet } from 'react-native';

import { Body, Button, Field, Heading, Row } from '@/modules/ui';

import { rememberedCert, savedSignature } from './api';
import { SignatureField } from './SignatureField';

export type Signer = { cert: string; exp: string; signature: string | null };

/** The signed-in instructor's own signature: the one saved on the website, or one drawn for this endorsement only. */
export function useMySigner() {
  const [cert, setCert] = useState('');
  const [exp, setExp] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [useNew, setUseNew] = useState(false);
  const [drawn, setDrawn] = useState<string | null>(null);

  useEffect(() => {
    void rememberedCert().then((c) => {
      setCert((v) => v || c.cert);
      setExp((v) => v || c.exp);
    });
    void savedSignature().then(setSaved);
  }, []);

  const usingSaved = !!saved && !useNew;
  const signer: Signer = { cert: cert.trim(), exp: exp.trim(), signature: usingSaved ? saved : drawn };
  return { signer, cert, setCert, exp, setExp, saved, usingSaved, setUseNew, drawn, setDrawn };
}

export function MySignerFields({ s }: { s: ReturnType<typeof useMySigner> }) {
  return (
    <>
      <Heading>Your signature</Heading>
      {s.usingSaved && s.saved ? (
        <Image source={{ uri: s.saved }} style={styles.saved} resizeMode="contain" accessibilityLabel="Your saved signature" />
      ) : (
        <SignatureField label="Signature for this endorsement only" value={s.drawn} onChange={s.setDrawn} />
      )}
      {s.saved ? (
        <Row>
          <Button size="small" variant="secondary" title={s.usingSaved ? 'Draw one instead' : 'Use my saved signature'} onPress={() => s.setUseNew(s.usingSaved)} />
        </Row>
      ) : (
        <Body muted>To reuse a signature, save one on the website under Settings, Signature.</Body>
      )}
      <CertFields cert={s.cert} exp={s.exp} onCert={s.setCert} onExp={s.setExp} />
    </>
  );
}

export function CertFields({ cert, exp, onCert, onExp }: { cert: string; exp: string; onCert: (v: string) => void; onExp: (v: string) => void }) {
  return (
    <>
      <Field label="CFI certificate number" value={cert} onChangeText={onCert} autoCapitalize="characters" autoCorrect={false} maxLength={50} />
      <Field label="RE end date or certificate expiration" value={exp} onChangeText={onExp} placeholder="e.g. 12-31-2026" autoCorrect={false} maxLength={50} />
    </>
  );
}

const styles = StyleSheet.create({
  saved: { height: 96, width: '100%', backgroundColor: '#fff', borderRadius: 10 },
});
