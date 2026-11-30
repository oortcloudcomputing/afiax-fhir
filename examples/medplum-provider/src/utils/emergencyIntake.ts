// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
//
// Emergency arrival: a patient who is unconscious, bleeding or brought in without ID is registered
// with what is known (sex, rough age, a name if any, who brought them) and checked in as an
// emergency at once, without the DHA Client Registry lookup. The record carries an "unverified"
// tag and a temporary emergency number until someone verifies the patient in the registry.

import type { MedplumClient, WithId } from '@medplum/core';
import type { Encounter, Patient } from '@medplum/fhirtypes';
import { KenyaRegistrationStatusSystem, KenyaUnverifiedEmergencyCode } from '@medplum/kenya-react';
import { ActPrioritySystem, checkInPatient, moveVisit } from './visits';

/** Tag on a patient registered without the DHA Client Registry lookup (cleared by Verify in DHA). */
export const RegistrationStatusSystem = KenyaRegistrationStatusSystem;
export const UnverifiedCode = KenyaUnverifiedEmergencyCode;
/** Temporary number given at an emergency arrival. */
export const EmergencyNumberSystem = 'https://afiax.africa/kenya/emergency-number';

export interface EmergencyIntake {
  readonly gender: 'male' | 'female' | 'unknown';
  /** Estimated age in years (0 for a baby). */
  readonly ageYears?: number;
  readonly given?: string;
  readonly family?: string;
  /** Who brought the patient, and their phone. */
  readonly broughtBy?: string;
  readonly broughtByPhone?: string;
  readonly reason?: string;
}

/**
 * Whether a patient was registered at an emergency arrival and is not yet verified in the registry.
 * @param patient - The patient.
 * @returns True when unverified.
 */
export function isUnverifiedEmergency(patient: Patient | undefined): boolean {
  return !!patient?.meta?.tag?.some((t) => t.system === RegistrationStatusSystem && t.code === UnverifiedCode);
}

/**
 * The temporary emergency number, e.g. EMG-301126-1420 (day, month, year, time in Nairobi).
 * @param now - The arrival time.
 * @returns The number.
 */
export function newEmergencyNumber(now = new Date()): string {
  const d = now.toLocaleString('sv-SE', { timeZone: 'Africa/Nairobi' }).replace(/\D/g, '');
  const suffix = String(Math.floor(Math.random() * 100)).padStart(2, '0');
  return `EMG-${d.slice(6, 8)}${d.slice(4, 6)}${d.slice(2, 4)}-${d.slice(8, 12)}${suffix}`;
}

/**
 * Builds the patient record for an emergency arrival.
 * @param intake - What is known.
 * @param now - The arrival time.
 * @returns The Patient to create.
 */
export function buildEmergencyPatient(intake: EmergencyIntake, now = new Date()): Patient {
  const number = newEmergencyNumber(now);
  const given = intake.given?.trim();
  const family = intake.family?.trim();
  const sex = { male: 'male', female: 'female', unknown: 'patient' }[intake.gender];
  const known = !!(given || family);
  const age = intake.ageYears;
  return {
    resourceType: 'Patient',
    meta: {
      tag: [
        {
          system: RegistrationStatusSystem,
          code: UnverifiedCode,
          display: 'Emergency arrival: not yet verified in the DHA Client Registry',
        },
      ],
    },
    identifier: [{ system: EmergencyNumberSystem, value: number, type: { text: 'Emergency number' } }],
    name: [
      known
        ? { use: 'usual', ...(given ? { given: [given] } : {}), ...(family ? { family } : {}) }
        : // Shown as "Unknown male (EMG-301126-142007)" until the patient is identified
          { use: 'temp', text: `Unknown ${sex} (${number})`, given: ['Unknown'], family: `${sex} (${number})` },
    ],
    gender: intake.gender,
    // An estimated age is stored as the birth year only
    ...(age !== undefined && age >= 0 ? { birthDate: String(now.getFullYear() - Math.floor(age)) } : {}),
    contact:
      intake.broughtBy?.trim() || intake.broughtByPhone?.trim()
        ? [
            {
              relationship: [{ text: 'Brought the patient in' }],
              ...(intake.broughtBy?.trim() ? { name: { text: intake.broughtBy.trim() } } : {}),
              ...(intake.broughtByPhone?.trim()
                ? { telecom: [{ system: 'phone' as const, value: intake.broughtByPhone.trim() }] }
                : {}),
            },
          ]
        : undefined,
  };
}

/**
 * Registers an emergency arrival and opens their visit as an emergency waiting for the clinician
 * (emergencies skip the triage queue; the nurse records vitals alongside).
 * @param medplum - The client.
 * @param intake - What is known.
 * @param now - The arrival time.
 * @returns The patient and the visit.
 */
export async function admitEmergency(
  medplum: MedplumClient,
  intake: EmergencyIntake,
  now = new Date()
): Promise<{ patient: WithId<Patient>; encounter: WithId<Encounter> }> {
  const patient = await medplum.createResource<Patient>(buildEmergencyPatient(intake, now));
  const arrived = await checkInPatient(medplum, patient, now);
  const reason = intake.reason?.trim();
  const encounter = await moveVisit(
    medplum,
    {
      ...arrived,
      priority: { coding: [{ system: ActPrioritySystem, code: 'EM', display: 'Emergency' }], text: 'Emergency' },
      ...(reason ? { reasonCode: [{ text: reason }] } : {}),
    },
    'triaged',
    now
  );
  return { patient, encounter };
}
