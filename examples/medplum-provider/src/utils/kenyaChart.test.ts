// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import type { Observation } from '@medplum/fhirtypes';
import { describe, expect, test } from 'vitest';
import { bannerIdentifiers, formatAge, groupVitals, latestVitals, patientInitials } from './kenyaChart';

const obs = (loinc: string, time: string, value?: number, bp?: [number, number]): Observation => ({
  resourceType: 'Observation',
  status: 'final',
  code: { coding: [{ system: 'http://loinc.org', code: loinc }] },
  effectiveDateTime: time,
  ...(value !== undefined ? { valueQuantity: { value } } : {}),
  ...(bp
    ? {
        component: [
          { code: { coding: [{ code: '8480-6' }] }, valueQuantity: { value: bp[0] } },
          { code: { coding: [{ code: '8462-4' }] }, valueQuantity: { value: bp[1] } },
        ],
      }
    : {}),
});

describe('Kenya chart helpers', () => {
  test('age in years, months or days', () => {
    expect(formatAge('1990-06-01', '2026-11-30')).toBe('36 y');
    expect(formatAge('2025-05-01', '2026-11-30')).toBe('18 mo');
    expect(formatAge('2026-11-20', '2026-11-30')).toBe('10 d');
    expect(formatAge(undefined)).toBeUndefined();
  });

  test('banner identifiers and initials', () => {
    const patient = {
      resourceType: 'Patient' as const,
      name: [{ given: ['Amina'], family: 'Otieno' }],
      identifier: [
        { system: 'https://afiax.africa/kenya/identifier/sha-number', value: 'SHA123' },
        { system: 'https://afiax.africa/kenya/identifier/client-registry-id', value: 'CR9' },
      ],
    };
    expect(bannerIdentifiers(patient)).toEqual([
      { label: 'CR', value: 'CR9' },
      { label: 'SHA', value: 'SHA123' },
    ]);
    expect(patientInitials(patient)).toBe('AO');
  });

  test('vitals group into sets, newest first, with BP as systolic/diastolic', () => {
    const list = [
      obs('85354-9', '2026-11-30T08:00:10Z', undefined, [120, 80]),
      obs('8310-5', '2026-11-30T08:00:40Z', 37.2),
      obs('8310-5', '2026-11-29T09:00:00Z', 38.5),
      obs('29463-7', '2026-11-29T09:00:00Z', 61),
    ];
    const rows = groupVitals(list);
    expect(rows).toHaveLength(2);
    expect(rows[0].values).toEqual({ bp: '120/80', temperature: '37.2' });
    const latest = latestVitals(list);
    expect(latest.temperature.value).toBe('37.2');
    expect(latest.weight.value).toBe('61');
  });
});
