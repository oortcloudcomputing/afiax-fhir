// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
//
// The made-up patient for offline development. Add the resources that your feature reads to `sampleRecord`.
import { indexSearchParameterBundle } from '@medplum/core';
import searchParameters from '../../../../packages/definitions/dist/fhir/r4/search-parameters.json';
import type { Bundle, Patient, Resource, SearchParameter } from '@medplum/fhirtypes';
import { MockClient } from '@medplum/mock';

export const samplePatient: Patient = {
  resourceType: 'Patient',
  id: 'achieng-otieno',
  name: [{ given: ['Achieng'], family: 'Otieno' }],
  gender: 'female',
  birthDate: '1988-03-14',
  telecom: [{ system: 'phone', value: '+254700000001' }],
  address: [{ city: 'Kisumu', country: 'KE' }],
};

const subject = { reference: 'Patient/achieng-otieno', display: 'Achieng Otieno' };

/**
 * A date some days from now, so that the sample record never looks old.
 * @param days - Days from now. Negative for the past.
 * @returns The date and time in ISO format.
 */
function daysFromNow(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString();
}

export const sampleRecord: Resource[] = [
  {
    resourceType: 'Observation',
    status: 'final',
    subject,
    effectiveDateTime: daysFromNow(-60),
    code: { coding: [{ system: 'http://loinc.org', code: '29463-7', display: 'Weight' }], text: 'Weight' },
    valueQuantity: { value: 71, unit: 'kg', system: 'http://unitsofmeasure.org', code: 'kg' },
  },
  {
    resourceType: 'Observation',
    status: 'final',
    subject,
    effectiveDateTime: daysFromNow(-5),
    code: { coding: [{ system: 'http://loinc.org', code: '29463-7', display: 'Weight' }], text: 'Weight' },
    valueQuantity: { value: 69.5, unit: 'kg', system: 'http://unitsofmeasure.org', code: 'kg' },
  },
  {
    resourceType: 'MedicationRequest',
    status: 'active',
    intent: 'order',
    subject,
    authoredOn: daysFromNow(-5),
    medicationCodeableConcept: { text: 'Metformin 500 mg tablets' },
    requester: { display: 'Dr. Wanjiru Kamau' },
    dosageInstruction: [{ text: 'One tablet twice a day, with food' }],
  },
  {
    resourceType: 'Appointment',
    status: 'booked',
    description: 'Diabetes clinic review',
    start: daysFromNow(9),
    end: daysFromNow(9),
    participant: [
      { actor: subject, status: 'accepted' },
      { actor: { display: 'Lakeside Clinic, Kisumu' }, status: 'accepted' },
    ],
  },
  {
    resourceType: 'Appointment',
    status: 'fulfilled',
    description: 'Diabetes clinic review',
    start: daysFromNow(-60),
    end: daysFromNow(-60),
    participant: [
      { actor: subject, status: 'accepted' },
      { actor: { display: 'Lakeside Clinic, Kisumu' }, status: 'accepted' },
    ],
  },
];

/**
 * A client that is signed in as the sample patient and keeps everything in memory.
 * @returns The client, with the sample record loaded.
 */
export async function createOfflineClient(): Promise<MockClient> {
  // Lets the in-memory client search by patient, code and so on, as a real server does
  indexSearchParameterBundle(searchParameters as unknown as Bundle<SearchParameter>);
  const medplum = new MockClient({ profile: samplePatient });
  await medplum.updateResource({ ...samplePatient, id: samplePatient.id as string });
  for (const resource of sampleRecord) {
    await medplum.createResource(resource);
  }
  return medplum;
}
