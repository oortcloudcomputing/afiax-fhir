// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
import { createOfflineClient } from './client';

test('The offline patient has a record that the pages can search', async () => {
  const medplum = await createOfflineClient();
  expect(medplum.getProfile()?.id).toBe('achieng-otieno');
  const patient = 'Patient/achieng-otieno';
  expect(await medplum.searchResources('Observation', { patient, code: '29463-7' })).toHaveLength(2);
  expect(await medplum.searchResources('MedicationRequest', { patient })).toHaveLength(1);
  expect(await medplum.searchResources('Appointment', { patient })).toHaveLength(2);
});
