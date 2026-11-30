// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { getKenyaDoseWarning, parseKenyaStrength, suggestKenyaDose, toProductDose } from './kenya-dose-guide';

describe('Kenya dose guide', () => {
  test('reads strength and form from the product name', () => {
    expect(parseKenyaStrength('Amoxicillin 500 mg Oral Capsule')).toEqual({
      mg: 500,
      form: 'capsule',
      perMl: undefined,
    });
    expect(parseKenyaStrength('Amoxicillin 125 mg/5 mL Oral Suspension')).toEqual({
      mg: 125,
      perMl: 5,
      form: 'liquid',
    });
    expect(parseKenyaStrength('Ceftriaxone')).toBeUndefined();
  });

  test('converts mg to tablets, capsules or mL when it divides cleanly', () => {
    expect(toProductDose(1000, 'Paracetamol 500 mg Oral Tablet')).toEqual({ doseValue: 2, doseUnit: 'tablet' });
    expect(toProductDose(1000, 'Paracetamol 1000 mg Oral Tablet')).toEqual({ doseValue: 1, doseUnit: 'tablet' });
    expect(toProductDose(250, 'Amoxicillin 125 mg/5 mL Oral Suspension')).toEqual({ doseValue: 10, doseUnit: 'mL' });
    expect(toProductDose(180, 'Paracetamol 500 mg Oral Tablet')).toEqual({ doseValue: 180, doseUnit: 'mg' });
    expect(toProductDose(1000, 'Ceftriaxone')).toEqual({ doseValue: 1, doseUnit: 'g' });
  });

  test('adult doses for common medicines', () => {
    expect(suggestKenyaDose('Paracetamol 1000 mg Oral Tablet', { ageYears: 40 })).toMatchObject({
      doseValue: 1,
      doseUnit: 'tablet',
      frequency: 'TDS',
      route: 'RT10025',
      durationDays: 3,
      basis: 'Adult dose',
    });
    expect(suggestKenyaDose('Amoxicillin 500 mg Oral Capsule', { ageYears: 30 })).toMatchObject({
      doseValue: 1,
      doseUnit: 'capsule',
      frequency: 'TDS',
      durationDays: 5,
    });
    expect(suggestKenyaDose('Ceftriaxone', { ageYears: 48 })).toMatchObject({
      doseValue: 1,
      doseUnit: 'g',
      route: 'RT10036',
    });
    expect(suggestKenyaDose('Fluconazole 150 mg Oral Capsule', { ageYears: 30 })).toMatchObject({
      frequency: 'STAT',
      durationDays: undefined,
    });
    expect(suggestKenyaDose('Some Unlisted Medicine 10 mg', { ageYears: 30 })).toBeUndefined();
  });

  test('children are dosed by weight, never above the adult dose', () => {
    expect(suggestKenyaDose('Amoxicillin 125 mg/5 mL Oral Suspension', { ageYears: 2, weightKg: 12 })).toMatchObject({
      doseValue: 19,
      doseUnit: 'mL',
      frequency: 'BD',
      basis: 'Child: 40 mg/kg for 12 kg',
    });
    expect(suggestKenyaDose('Paracetamol 120 mg/5 mL Oral Suspension', { ageYears: 3, weightKg: 14 })).toMatchObject({
      doseValue: 9,
      doseUnit: 'mL',
      frequency: 'QID',
    });
    expect(suggestKenyaDose('Ceftriaxone', { ageYears: 10, weightKg: 38 })).toMatchObject({
      doseValue: 1900,
      doseUnit: 'mg',
    });
    // No weight, no child dose
    expect(suggestKenyaDose('Amoxicillin 250 mg Oral Capsule', { ageYears: 4 })).toBeUndefined();
    // Not suggested for children where the guide has no child dose
    expect(suggestKenyaDose('Ciprofloxacin 500 mg Oral Tablet', { ageYears: 6, weightKg: 20 })).toBeUndefined();
  });

  test('age bands and weight bands', () => {
    expect(
      suggestKenyaDose('Zinc Sulphate 20 mg Dispersible Tablet', { ageYears: 0, ageMonths: 4, weightKg: 6 })
    ).toMatchObject({ doseValue: 0.5, doseUnit: 'tablet' });
    expect(
      suggestKenyaDose('Albendazole 400 mg Chewable Tablet', { ageYears: 1, ageMonths: 18, weightKg: 10 })
    ).toMatchObject({ doseValue: 0.5, doseUnit: 'tablet' });
    expect(
      suggestKenyaDose('Artemether/Lumefantrine 20 mg/120 mg Oral Tablet', { ageYears: 4, weightKg: 16 })
    ).toMatchObject({ doseValue: 2, doseUnit: 'tablet', frequency: 'BD', durationDays: 3 });
    expect(suggestKenyaDose('Artemether/Lumefantrine 20 mg/120 mg Oral Tablet', { ageYears: 30 })).toMatchObject({
      doseValue: 4,
    });
    expect(suggestKenyaDose('Artesunate 60 mg Injection', { ageYears: 30, weightKg: 60 })).toMatchObject({
      doseValue: 145,
      doseUnit: 'mg',
    });
    expect(suggestKenyaDose('Artesunate 60 mg Injection', { ageYears: 30 })).toBeUndefined();
  });

  test('warns about 1000 tablets', () => {
    expect(getKenyaDoseWarning(1000, 'tablet')).toBe('1000 tablets per dose is unusually high. Did you mean 1000 mg?');
    expect(getKenyaDoseWarning(2, 'tablet')).toBeUndefined();
    expect(getKenyaDoseWarning(1000, 'mg')).toBeUndefined();
  });
});
