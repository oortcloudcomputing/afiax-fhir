// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { getKenyaVitalFlag, worseKenyaVitalFlag } from './vital-flags';

describe('vital sign flags', () => {
  test('adults follow NEWS2 bands', () => {
    expect(getKenyaVitalFlag('temperature', 37)).toEqual({ level: 'normal' });
    expect(getKenyaVitalFlag('temperature', 38.5)).toEqual({ level: 'abnormal', label: 'Fever' });
    expect(getKenyaVitalFlag('temperature', 39.6)).toEqual({ level: 'critical', label: 'High fever' });
    expect(getKenyaVitalFlag('pulse', 128)?.level).toBe('abnormal');
    expect(getKenyaVitalFlag('pulse', 135)?.level).toBe('critical');
    expect(getKenyaVitalFlag('oxygenSaturation', 94)?.level).toBe('abnormal');
    expect(getKenyaVitalFlag('oxygenSaturation', 90)?.level).toBe('critical');
    expect(getKenyaVitalFlag('respiratoryRate', 26)?.level).toBe('critical');
    expect(getKenyaVitalFlag('systolic', 150)).toEqual({ level: 'abnormal', label: 'High blood pressure' });
    expect(getKenyaVitalFlag('systolic', 85)?.level).toBe('critical');
    expect(getKenyaVitalFlag('diastolic', 112)?.level).toBe('critical');
    expect(getKenyaVitalFlag('weight', 70)).toBeUndefined();
  });

  test('children use WHO fast breathing, SpO2 below 90 and MUAC', () => {
    expect(getKenyaVitalFlag('respiratoryRate', 45, 24)).toEqual({ level: 'abnormal', label: 'Fast breathing' });
    expect(getKenyaVitalFlag('respiratoryRate', 45, 72)).toEqual({ level: 'critical', label: 'Very fast breathing' });
    expect(getKenyaVitalFlag('respiratoryRate', 45, 6)).toEqual({ level: 'normal' });
    expect(getKenyaVitalFlag('respiratoryRate', 62, 1)?.level).toBe('abnormal');
    expect(getKenyaVitalFlag('oxygenSaturation', 89, 24)?.level).toBe('critical');
    expect(getKenyaVitalFlag('muac', 11.2, 18)).toEqual({ level: 'critical', label: 'Severe acute malnutrition' });
    expect(getKenyaVitalFlag('muac', 12, 18)?.level).toBe('abnormal');
    expect(getKenyaVitalFlag('pulse', 140, 24)).toBeUndefined();
  });

  test('a blood pressure takes the worse of its two readings', () => {
    expect(worseKenyaVitalFlag(getKenyaVitalFlag('systolic', 130), getKenyaVitalFlag('diastolic', 112))?.level).toBe(
      'critical'
    );
  });
});
