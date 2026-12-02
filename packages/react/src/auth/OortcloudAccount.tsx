// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
// The way back from an Afiax app to the customer's Oortcloud account, where every service the
// organisation has is listed (ADR-015 §11): provider.<env> → account.<env>/portal.
import { Center, Loader, Text } from '@mantine/core';
import type { JSX } from 'react';
import { useEffect } from 'react';

/**
 * The Oortcloud account portal for this app's environment (provider.<env> → account.<env>/portal).
 * @param host - The app's host name.
 * @returns The portal URL, or undefined on localhost and other hosts outside afiax.africa.
 */
export function oortcloudAccountUrl(host: string = window.location.hostname): string | undefined {
  const m = /^[^.]+\.((?:[^.]+\.)*afiax\.africa)$/.exec(host);
  return m ? `https://account.${m[1]}/portal` : undefined;
}

/**
 * /oortcloud in each Afiax app: on to the Oortcloud account portal.
 * @returns A loader while the browser moves on.
 */
export function OortcloudAccountRedirect(): JSX.Element {
  const url = oortcloudAccountUrl();
  useEffect(() => {
    if (url) {
      window.location.assign(url);
    }
  }, [url]);
  return (
    <Center h="60vh">
      {url ? <Loader /> : <Text c="dimmed">The Oortcloud account is not available on this server.</Text>}
    </Center>
  );
}
