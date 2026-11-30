// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
//
// DHA Client Registry lookup (Patient/$kenya-registry-lookup) shared by registration and by the
// later verification of a patient admitted as an emergency without ID.

import type { KenyaPatientIdentificationType, MedplumClient } from '@medplum/core';
import { KenyaPatientIdentifierSystems } from '@medplum/core';
import type { Parameters, Patient } from '@medplum/fhirtypes';
import { CLIENT_REGISTRY_ID_URL } from './KenyaPatientRegistration';

/** Tag on a patient registered at an emergency arrival, not yet verified in the registry. */
export const KenyaRegistrationStatusSystem = 'https://afiax.africa/kenya/registration-status';
export const KenyaUnverifiedEmergencyCode = 'unverified-emergency';

export interface KenyaRegistryPerson {
  readonly clientRegistryId?: string;
  readonly givenName: string;
  readonly familyName: string;
  readonly birthDate?: string;
  readonly gender: 'male' | 'female' | 'other' | 'unknown';
}

interface DhaPatientMessage {
  readonly found?: number | string | boolean | null;
  readonly client_registry_id?: string | null;
  readonly first_name?: string | null;
  readonly last_name?: string | null;
  readonly date_of_birth?: string | null;
  readonly gender?: string | null;
}

function normalizeGender(g: string | null | undefined): KenyaRegistryPerson['gender'] {
  const lower = g?.toLowerCase();
  if (lower === 'male' || lower === 'm') {
    return 'male';
  }
  if (lower === 'female' || lower === 'f') {
    return 'female';
  }
  return lower ? 'other' : 'unknown';
}

/**
 * Looks a person up in the DHA Client Registry by their government ID.
 * @param medplum - The client.
 * @param idType - The ID type.
 * @param idNumber - The ID number.
 * @returns The person, or undefined when the registry does not know them.
 */
export async function lookupKenyaClientRegistry(
  medplum: MedplumClient,
  idType: KenyaPatientIdentificationType,
  idNumber: string
): Promise<KenyaRegistryPerson | undefined> {
  const resp = await medplum.post<Parameters>(medplum.fhirUrl('Patient', '$kenya-registry-lookup'), {
    resourceType: 'Parameters',
    parameter: [
      { name: 'identificationType', valueString: idType },
      { name: 'identificationNumber', valueString: idNumber.trim() },
    ],
  });
  const raw = resp.parameter?.find((p) => p.name === 'result')?.valueString;
  const result = raw ? (JSON.parse(raw) as ({ message?: DhaPatientMessage } & DhaPatientMessage) | null) : undefined;
  const msg = result?.message ?? result ?? undefined;
  if (!msg || !(msg.found === 1 || msg.found === true || msg.found === '1')) {
    return undefined;
  }
  return {
    clientRegistryId: msg.client_registry_id ?? undefined,
    givenName: msg.first_name?.trim() ?? '',
    familyName: msg.last_name?.trim() ?? '',
    birthDate: msg.date_of_birth?.trim() || undefined,
    gender: normalizeGender(msg.gender),
  };
}

/**
 * Whether a patient was admitted as an emergency and is not yet verified in the registry.
 * @param patient - The patient.
 * @returns True when unverified.
 */
export function isKenyaUnverifiedPatient(patient: Patient | undefined): boolean {
  return !!patient?.meta?.tag?.some(
    (t) => t.system === KenyaRegistrationStatusSystem && t.code === KenyaUnverifiedEmergencyCode
  );
}

/**
 * Updates an emergency patient with their verified registry details: official name, birth date,
 * sex and government ID (with the Client Registry id), and drops the unverified tag. The temporary
 * name is kept as an old name and the emergency number stays, so earlier records still trace.
 * @param patient - The emergency patient.
 * @param idType - The ID type looked up.
 * @param idNumber - The ID number looked up.
 * @param person - The registry's answer.
 * @returns The updated Patient.
 */
export function applyKenyaRegistryVerification(
  patient: Patient,
  idType: KenyaPatientIdentificationType,
  idNumber: string,
  person: KenyaRegistryPerson
): Patient {
  const system = KenyaPatientIdentifierSystems[idType];
  return {
    ...patient,
    meta: {
      ...patient.meta,
      tag: (patient.meta?.tag ?? []).filter(
        (t) => !(t.system === KenyaRegistrationStatusSystem && t.code === KenyaUnverifiedEmergencyCode)
      ),
    },
    name: [
      { use: 'official', family: person.familyName, ...(person.givenName ? { given: [person.givenName] } : {}) },
      ...(patient.name ?? []).map((n) => ({ ...n, use: 'old' as const })),
    ],
    gender: person.gender,
    ...(person.birthDate ? { birthDate: person.birthDate } : {}),
    identifier: [
      ...(patient.identifier ?? []).filter((i) => i.system !== system),
      {
        system,
        value: idNumber.trim(),
        type: { text: idType },
        ...(person.clientRegistryId
          ? { extension: [{ url: CLIENT_REGISTRY_ID_URL, valueString: person.clientRegistryId }] }
          : {}),
      },
    ],
  };
}
