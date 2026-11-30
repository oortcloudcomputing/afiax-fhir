// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { formatHumanName } from '@medplum/core';
import type { HumanName } from '@medplum/fhirtypes';
import { MockClient } from '@medplum/mock';
import { describe, expect, test } from 'vitest';
import { admitEmergency, buildEmergencyPatient, isUnverifiedEmergency, newEmergencyNumber } from './emergencyIntake';
import { getTriagePriority } from './visits';

const now = new Date('2026-11-30T11:20:05Z');

describe('emergency arrival', () => {
  test('an unknown patient gets a temporary name and number, an estimated birth year and the unverified tag', () => {
    const p = buildEmergencyPatient(
      { gender: 'male', ageYears: 30, broughtBy: 'Police', broughtByPhone: '0711000000' },
      now
    );
    expect(newEmergencyNumber(now)).toMatch(/^EMG-301126-1420\d\d$/);
    expect(formatHumanName(p.name?.[0] as HumanName)).toMatch(/^Unknown male \(EMG-301126-1420\d\d\)$/);
    expect(p.birthDate).toBe('1996');
    expect(isUnverifiedEmergency(p)).toBe(true);
    expect(p.contact?.[0].telecom?.[0].value).toBe('0711000000');
    expect(p.identifier?.[0].value).toMatch(/^EMG-/);
  });

  test('a known name is kept', () => {
    const p = buildEmergencyPatient({ gender: 'female', given: 'Amina', family: 'Otieno' }, now);
    expect(p.name?.[0]).toEqual({ use: 'usual', given: ['Amina'], family: 'Otieno' });
    expect(p.birthDate).toBeUndefined();
  });

  test('admitting checks the patient in as an emergency waiting for the clinician', async () => {
    const medplum = new MockClient();
    const { patient, encounter } = await admitEmergency(
      medplum,
      { gender: 'unknown', reason: 'Road traffic accident' },
      now
    );
    expect(patient.id).toBeDefined();
    expect(encounter.status).toBe('triaged');
    expect(getTriagePriority(encounter)?.code).toBe('EM');
    expect(encounter.reasonCode?.[0].text).toBe('Road traffic accident');
    expect(encounter.subject?.reference).toBe(`Patient/${patient.id}`);
  });
});
