// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Loader, Stack, Text, Title } from '@mantine/core';
import { showNotification } from '@mantine/notifications';
import { normalizeErrorString } from '@medplum/core';
import { AfiaxIamButton, Logo, SignInForm, useMedplum } from '@medplum/react';
import type { JSX } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { getDemoEmail, signInToDemo } from '../demo';

/**
 * Sign-in for clinicians and facility staff (ADR-015 section 11): "Sign in with Afiax IAM" first,
 * for every facility and any email domain; email and password below it for the accounts that
 * still have one. ?project= picks the facility (the portal's EHR tile), ?iam=1 starts Afiax IAM at
 * once, ?login= finishes an Afiax IAM sign-in that came back here, and ?demo=<role> signs in to the
 * public demo as that role (the website's demo page).
 * @returns The sign-in page.
 */
export function SignInPage(): JSX.Element {
  const medplum = useMedplum();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const projectId = searchParams.get('project') || undefined;
  const login = searchParams.get('login') || undefined;
  const demoEmail = getDemoEmail(searchParams.get('demo'));
  const [demoPending, setDemoPending] = useState(!!demoEmail);
  const demoStarted = useRef(false);

  useEffect(() => {
    if (!demoEmail || demoStarted.current) {
      return;
    }
    demoStarted.current = true;
    signInToDemo(medplum, demoEmail)
      .then(() => navigate('/', { replace: true })?.catch(console.error))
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
    <SignInForm onSuccess={() => navigate('/', { replace: true })?.catch(console.error)} login={login} projectId={projectId}>
      <Logo size={32} />
      <Title order={3} py="lg">
        Sign in to Afiax Provider
      </Title>
      {!login && <AfiaxIamButton projectId={projectId} autoStart={searchParams.get('iam') === '1'} />}
    </SignInForm>
  );
}
