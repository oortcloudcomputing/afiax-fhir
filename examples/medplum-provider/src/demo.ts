// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
//
// The public demo (www.afiax.africa/demo/): "Open as Nurse" links here with ?demo=nurse and the app
// signs in to the shared demo login for that role. The demo accounts exist only on UAT, in their own
// project "Afiax Demo Clinic" (synthetic data, no DHA connection); the password is published on the
// demo page. Anywhere else the sign-in fails and the normal form is shown.
import type { MedplumClient } from '@medplum/core';

export const DemoProjectId = '13b2835d-a331-4c40-9fbb-22d33c708048';
export const DemoPassword = 'demo1234';
export const DemoStaffRoles = [
  'front-desk',
  'nurse',
  'clinician',
  'pharmacy',
  'laboratory',
  'department',
  'cashier',
  'facility-admin',
] as const;

/**
 * Returns the demo login email for a ?demo= value, or undefined when it is not a demo role.
 * @param role - The ?demo= value.
 * @returns The demo account's email.
 */
export function getDemoEmail(role: string | null | undefined): string | undefined {
  return role && (DemoStaffRoles as readonly string[]).includes(role) ? `demo-${role}@demo.afiax.africa` : undefined;
}

/**
 * Signs in to a demo account (any earlier session on this device is replaced).
 * @param medplum - The Medplum client.
 * @param email - The demo account's email (from getDemoEmail).
 */
export async function signInToDemo(medplum: MedplumClient, email: string): Promise<void> {
  const response = await medplum.startLogin({
    email,
    password: DemoPassword,
    projectId: DemoProjectId,
    remember: false,
  });
  if (!response.code) {
    throw new Error('Demo sign-in did not complete');
  }
  await medplum.processCode(response.code);
}
