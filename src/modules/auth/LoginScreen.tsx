import { useState } from 'react';
import { KeyboardAvoidingView, Linking, Platform, View } from 'react-native';

import { WEB_URL } from '@/config';
import { errorText } from '@/modules/core/api';
import { Body, Button, ErrorText, Field, Screen, Title } from '@/modules/ui';

import { useAuth } from './AuthContext';

export default function LoginScreen() {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen
        edgeToEdge
        actions={
          <>
            {/* Sign-up is on the website's pilot form (email confirmation, then sign in here).
                In-app sign-up with an email code comes later. */}
            <Button title="Create account" variant="secondary" onPress={() => Linking.openURL(`${WEB_URL}/register?type=pilot`)} />
            <Button title="Sign in" onPress={submit} loading={busy} />
          </>
        }>
        <View style={{ height: 60 }} />
        <Title>FlightElevate</Title>
        <Body muted>Your pilot logbook, aircraft and maps.</Body>
        <View style={{ height: 12 }} />
        <Field
          label="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          textContentType="username"
        />
        <Field
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete="password"
          textContentType="password"
          onSubmitEditing={submit}
        />
        <ErrorText>{error}</ErrorText>
      </Screen>
    </KeyboardAvoidingView>
  );
}
