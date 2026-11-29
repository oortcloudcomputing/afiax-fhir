// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Loader, Stack, Text } from '@mantine/core';
import { showNotification } from '@mantine/notifications';
import { normalizeErrorString } from '@medplum/core';
import { SignInForm, useMedplum } from '@medplum/react';
import type { JSX } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { AuthLayout } from '../components/AuthLayout';
import { MEDPLUM_GOOGLE_CLIENT_ID, MEDPLUM_PROJECT_ID } from '../config';
import { getDemoEmail, signInToDemo } from '../demo';

export function SignInPage(): JSX.Element {
  const medplum = useMedplum();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // ?demo=patient signs in to the public demo patient (the website's demo page)
  const demoEmail = getDemoEmail(searchParams.get('demo'));
  const [demoPending, setDemoPending] = useState(!!demoEmail);
  const demoStarted = useRef(false);

  useEffect(() => {
    if (!demoEmail || demoStarted.current) {
      return;
    }
    demoStarted.current = true;
    signInToDemo(medplum, demoEmail)
      .then(() => navigate('/')?.catch(console.error))
      .catch((err: unknown) => {
        showNotification({ color: 'red', message: `Demo sign-in failed: ${normalizeErrorString(err)}` });
        setDemoPending(false);
      });
  }, [medplum, navigate, demoEmail]);

  if (demoPending) {
    return (
      <Stack align="center" justify="center" h="100vh">
        <Loader />
        <Text>Opening the Afiax demo…</Text>
      </Stack>
    );
  }

  return (
    <AuthLayout>
      <SignInForm
        projectId={MEDPLUM_PROJECT_ID}
        googleClientId={MEDPLUM_GOOGLE_CLIENT_ID}
        onSuccess={() => navigate('/')?.catch(console.error)}
      >
        <h2>Sign in to My Afiax</h2>
      </SignInForm>
    </AuthLayout>
  );
}
