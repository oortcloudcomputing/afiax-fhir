// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
//
// Suggested doses for common medicines on the Kenya Essential Medicines List, so order entry can
// prefill dose, unit, frequency, route and duration when a medicine is chosen. These are the usual
// standard doses (adult; children by weight, never above the adult dose; artemether-lumefantrine by
// weight band as in the Kenya malaria guidelines). They are a starting point: the prescriber checks
// them against the patient and changes any field. A medicine not listed gets no suggestion.

import { getKenyaDoseUnit } from '@medplum/core';

export interface KenyaDoseRule {
  /** The amount per dose, in `unit`. */
  readonly amount: number;
  /** mg (converted to the product's tablets, capsules or mL where it divides cleanly), or a countable unit. */
  readonly unit: 'mg' | 'g' | 'mcg' | 'IU' | 'tablet' | 'puff' | 'sachet';
  readonly frequency: string;
  readonly route: string;
  /** Course length; undefined for a single (STAT) dose. */
  readonly days?: number;
  /** Dosed by weight in adults too (amount is ignored); no suggestion without a weight. */
  readonly mgPerKg?: number;
}

export interface KenyaChildDoseRule {
  /** Dose by weight; or use ageDoses. */
  readonly mgPerKg?: number;
  /** Fixed doses by age, youngest first (zinc, albendazole). */
  readonly ageDoses?: readonly { readonly minMonths: number; readonly mg: number }[];
  /** Never above this per dose (usually the adult dose). */
  readonly maxMg: number;
  readonly frequency: string;
  readonly route: string;
  readonly days?: number;
  /** Not suggested below this age. */
  readonly minAgeMonths?: number;
}

export interface KenyaWeightBand {
  readonly minKg: number;
  readonly amount: number;
  readonly unit: KenyaDoseRule['unit'];
}

export interface KenyaDoseGuideEntry {
  /** Matches the generic name at the start of the product name. */
  readonly match: RegExp;
  readonly adult?: KenyaDoseRule;
  readonly child?: KenyaChildDoseRule;
  /** Dose by body weight (any age), heaviest band last. */
  readonly weightBands?: {
    readonly bands: readonly KenyaWeightBand[];
    readonly frequency: string;
    readonly route: string;
    readonly days: number;
  };
  /** Shown with the suggestion. */
  readonly note?: string;
}

const ORAL = 'RT10025';
const IV = 'RT10036';
const INH = 'RT10007';

export const KenyaDoseGuide: readonly KenyaDoseGuideEntry[] = [
  {
    match: /^artemether\s*\/?\s*-?\s*lumefantrine|^\bAL\b/i,
    weightBands: {
      bands: [
        { minKg: 5, amount: 1, unit: 'tablet' },
        { minKg: 15, amount: 2, unit: 'tablet' },
        { minKg: 25, amount: 3, unit: 'tablet' },
        { minKg: 35, amount: 4, unit: 'tablet' },
      ],
      frequency: 'BD',
      route: ORAL,
      days: 3,
    },
    note: '20/120 mg tablets by weight; give the second dose 8 hours after the first, with food',
  },
  {
    match: /^artesunate/i,
    adult: { amount: 0, mgPerKg: 2.4, unit: 'mg', frequency: 'Q12H', route: IV, days: 1 },
    child: { mgPerKg: 3, maxMg: 240, frequency: 'Q12H', route: IV, days: 1 },
    note: 'Severe malaria: 2.4 mg/kg (3 mg/kg under 20 kg) at 0, 12 and 24 hours, then daily until oral treatment',
  },
  {
    match: /^amoxicillin(?!.*clavul)/i,
    adult: { amount: 500, unit: 'mg', frequency: 'TDS', route: ORAL, days: 5 },
    child: { mgPerKg: 40, maxMg: 1000, frequency: 'BD', route: ORAL, days: 5 },
  },
  {
    match: /^amoxicillin.*clavul|^co-?amoxiclav/i,
    adult: { amount: 625, unit: 'mg', frequency: 'TDS', route: ORAL, days: 5 },
    child: { mgPerKg: 25, maxMg: 625, frequency: 'BD', route: ORAL, days: 5 },
  },
  {
    match: /^paracetamol|^acetaminophen/i,
    adult: { amount: 1000, unit: 'mg', frequency: 'TDS', route: ORAL, days: 3 },
    child: { mgPerKg: 15, maxMg: 1000, frequency: 'QID', route: ORAL, days: 3 },
  },
  {
    match: /^ibuprofen/i,
    adult: { amount: 400, unit: 'mg', frequency: 'TDS', route: ORAL, days: 3 },
    child: { mgPerKg: 10, maxMg: 400, frequency: 'TDS', route: ORAL, days: 3, minAgeMonths: 3 },
    note: 'Take with food',
  },
  {
    match: /^diclofenac/i,
    adult: { amount: 50, unit: 'mg', frequency: 'TDS', route: ORAL, days: 3 },
    note: 'Injection: 75 mg IM as a single dose',
  },
  {
    match: /^metronidazole/i,
    adult: { amount: 400, unit: 'mg', frequency: 'TDS', route: ORAL, days: 7 },
    child: { mgPerKg: 7.5, maxMg: 400, frequency: 'TDS', route: ORAL, days: 7 },
  },
  {
    match: /^ciprofloxacin/i,
    adult: { amount: 500, unit: 'mg', frequency: 'BD', route: ORAL, days: 5 },
  },
  {
    match: /^ceftriaxone/i,
    adult: { amount: 1000, unit: 'mg', frequency: 'OD', route: IV, days: 5 },
    child: { mgPerKg: 50, maxMg: 2000, frequency: 'OD', route: IV, days: 5 },
    note: 'Meningitis: 100 mg/kg (max 4 g) daily',
  },
  {
    match: /^gentamicin/i,
    adult: { amount: 0, mgPerKg: 5, unit: 'mg', frequency: 'OD', route: IV, days: 5 },
    child: { mgPerKg: 7.5, maxMg: 400, frequency: 'OD', route: IV, days: 5 },
    note: '5 mg/kg daily in adults (7.5 mg/kg in children); check kidney function',
  },
  {
    match: /^benzylpenicillin/i,
    child: { mgPerKg: 30, maxMg: 1200, frequency: 'QID', route: IV, days: 5 },
    adult: { amount: 1200, unit: 'mg', frequency: 'QID', route: IV, days: 5 },
    note: 'Children: 50,000 IU/kg (30 mg/kg) six-hourly',
  },
  {
    match: /^flucloxacillin|^cloxacillin/i,
    adult: { amount: 500, unit: 'mg', frequency: 'QID', route: ORAL, days: 7 },
    child: { mgPerKg: 25, maxMg: 500, frequency: 'QID', route: ORAL, days: 7 },
  },
  {
    match: /^azithromycin/i,
    adult: { amount: 500, unit: 'mg', frequency: 'OD', route: ORAL, days: 3 },
    child: { mgPerKg: 10, maxMg: 500, frequency: 'OD', route: ORAL, days: 3 },
  },
  {
    match: /^doxycycline/i,
    adult: { amount: 100, unit: 'mg', frequency: 'BD', route: ORAL, days: 7 },
    note: 'Not for children under 8 or in pregnancy',
  },
  {
    match: /^(cotrimoxazole|co-trimoxazole|sulfamethoxazole)/i,
    adult: { amount: 960, unit: 'mg', frequency: 'BD', route: ORAL, days: 5 },
    child: { mgPerKg: 24, maxMg: 960, frequency: 'BD', route: ORAL, days: 5, minAgeMonths: 1 },
  },
  {
    match: /^nitrofurantoin/i,
    adult: { amount: 100, unit: 'mg', frequency: 'BD', route: ORAL, days: 5 },
  },
  {
    match: /^fluconazole/i,
    adult: { amount: 150, unit: 'mg', frequency: 'STAT', route: ORAL },
  },
  {
    match: /^albendazole/i,
    adult: { amount: 400, unit: 'mg', frequency: 'STAT', route: ORAL },
    child: {
      ageDoses: [
        { minMonths: 12, mg: 200 },
        { minMonths: 24, mg: 400 },
      ],
      maxMg: 400,
      frequency: 'STAT',
      route: ORAL,
      minAgeMonths: 12,
    },
  },
  {
    match: /^omeprazole/i,
    adult: { amount: 20, unit: 'mg', frequency: 'OD', route: ORAL, days: 14 },
  },
  {
    match: /^metformin/i,
    adult: { amount: 500, unit: 'mg', frequency: 'BD', route: ORAL, days: 30 },
    note: 'Take with meals',
  },
  {
    match: /^amlodipine/i,
    adult: { amount: 5, unit: 'mg', frequency: 'OD', route: ORAL, days: 30 },
  },
  {
    match: /^hydrochlorothiazide/i,
    adult: { amount: 25, unit: 'mg', frequency: 'OD', route: ORAL, days: 30 },
  },
  {
    match: /^enalapril/i,
    adult: { amount: 5, unit: 'mg', frequency: 'OD', route: ORAL, days: 30 },
  },
  {
    match: /^prednisolone/i,
    adult: { amount: 40, unit: 'mg', frequency: 'OD', route: ORAL, days: 5 },
    child: { mgPerKg: 1, maxMg: 40, frequency: 'OD', route: ORAL, days: 3 },
  },
  {
    match: /^cetirizine/i,
    adult: { amount: 10, unit: 'mg', frequency: 'OD', route: ORAL, days: 5 },
  },
  {
    match: /^chlorphenamine|^chlorpheniramine/i,
    adult: { amount: 4, unit: 'mg', frequency: 'TDS', route: ORAL, days: 5 },
  },
  {
    match: /^salbutamol.*(inhal|aerosol|mdi)/i,
    adult: { amount: 2, unit: 'puff', frequency: 'QID', route: INH, days: 5 },
    note: 'Use a spacer; more often during an attack',
  },
  {
    match: /^zinc/i,
    adult: { amount: 20, unit: 'mg', frequency: 'OD', route: ORAL, days: 10 },
    child: {
      ageDoses: [
        { minMonths: 0, mg: 10 },
        { minMonths: 6, mg: 20 },
      ],
      maxMg: 20,
      frequency: 'OD',
      route: ORAL,
      days: 10,
    },
    note: 'Diarrhoea: 10 to 14 days',
  },
  {
    match: /^oral rehydration|^ORS/i,
    adult: { amount: 1, unit: 'sachet', frequency: 'QID', route: ORAL, days: 3 },
    note: 'One sachet in 1 litre of clean water; give after each loose stool',
  },
  {
    match: /^ferrous/i,
    adult: { amount: 200, unit: 'mg', frequency: 'OD', route: ORAL, days: 30 },
  },
  {
    match: /^folic acid/i,
    adult: { amount: 5, unit: 'mg', frequency: 'OD', route: ORAL, days: 30 },
  },
  {
    match: /^tramadol/i,
    adult: { amount: 50, unit: 'mg', frequency: 'TDS', route: ORAL, days: 3 },
  },
  {
    match: /^hyoscine/i,
    adult: { amount: 20, unit: 'mg', frequency: 'TDS', route: ORAL, days: 3 },
  },
  {
    match: /^metoclopramide/i,
    adult: { amount: 10, unit: 'mg', frequency: 'TDS', route: ORAL, days: 3 },
  },
];

export interface KenyaDoseSuggestion {
  readonly doseValue: number;
  readonly doseUnit: string;
  readonly frequency: string;
  readonly route: string;
  readonly durationDays?: number;
  /** Why this dose, e.g. "Adult dose" or "Child, 40 mg/kg for 12 kg". */
  readonly basis: string;
  readonly note?: string;
}

export interface KenyaDosePatient {
  readonly ageYears?: number;
  readonly ageMonths?: number;
  readonly weightKg?: number;
}

/** Product strength from its name: "500 mg Oral Capsule", "125 mg/5 mL Suspension". */
interface Strength {
  readonly mg: number;
  /** mL the strength is per (liquids). */
  readonly perMl?: number;
  readonly form?: 'tablet' | 'capsule' | 'liquid';
}

/**
 * Reads the strength and form from a KNHTS product name.
 * @param display - The product name.
 * @returns The strength, or undefined when the name has none.
 */
export function parseKenyaStrength(display: string): Strength | undefined {
  const m = /(\d+(?:\.\d+)?)\s*(mg|g|mcg)\b(?:\s*\/\s*(\d+(?:\.\d+)?)?\s*ml\b)?/i.exec(display);
  if (!m) {
    return undefined;
  }
  const factor = { mg: 1, g: 1000, mcg: 0.001 }[m[2].toLowerCase() as 'mg' | 'g' | 'mcg'];
  const mg = Number(m[1]) * factor;
  const liquid = /\/\s*\d*\s*ml|\b(syrup|suspension|solution|injection|infusion)\b/i.test(display);
  let form: Strength['form'];
  if (/\btablets?\b/i.test(display)) {
    form = 'tablet';
  } else if (/\bcapsules?\b/i.test(display)) {
    form = 'capsule';
  } else if (liquid && m[3] !== undefined) {
    form = 'liquid';
  } else if (liquid && /\/\s*ml/i.test(display)) {
    form = 'liquid';
  }
  return { mg, perMl: form === 'liquid' ? Number(m[3] ?? 1) : undefined, form };
}

const round = (n: number, step: number): number => Math.round(n / step) * step;

/**
 * Expresses a dose in mg the way the product is given: whole or half tablets, whole capsules, mL of
 * a liquid, or mg when it does not divide cleanly (or the product name has no strength).
 * @param mg - The dose in mg.
 * @param display - The product name.
 * @returns The dose value and unit.
 */
export function toProductDose(mg: number, display: string): { doseValue: number; doseUnit: string } {
  const strength = parseKenyaStrength(display);
  if (strength?.form === 'tablet' || strength?.form === 'capsule') {
    const count = mg / strength.mg;
    const step = strength.form === 'tablet' ? 0.5 : 1;
    const rounded = round(count, step);
    if (rounded >= step && rounded <= 4 && Math.abs(rounded - count) / count <= 0.1) {
      return { doseValue: rounded, doseUnit: strength.form };
    }
  }
  if (strength?.form === 'liquid' && strength.perMl) {
    const ml = round((mg / strength.mg) * strength.perMl, 0.5);
    if (ml >= 0.5) {
      return { doseValue: ml, doseUnit: 'mL' };
    }
  }
  if (mg >= 1000 && mg % 1000 === 0) {
    return { doseValue: mg / 1000, doseUnit: 'g' };
  }
  return { doseValue: mg, doseUnit: 'mg' };
}

/**
 * Children are dosed by weight until 12 years (or under 40 kg).
 * @param patient - The patient's age and weight.
 * @returns True for a child.
 */
function isChild(patient: KenyaDosePatient): boolean {
  if (patient.ageYears !== undefined) {
    return patient.ageYears < 12 && (patient.weightKg === undefined || patient.weightKg < 40);
  }
  return patient.weightKg !== undefined && patient.weightKg < 40;
}

/**
 * The suggested dose for a medicine and patient, or undefined when the medicine is not in the guide
 * (or a child's dose needs a weight that is not recorded).
 * @param display - The product name, e.g. "Amoxicillin 250 mg Oral Capsule".
 * @param patient - The patient's age and latest weight.
 * @returns The suggestion.
 */
export function suggestKenyaDose(
  display: string | undefined,
  patient: KenyaDosePatient = {}
): KenyaDoseSuggestion | undefined {
  const name = display?.trim() ?? '';
  const entry = KenyaDoseGuide.find((e) => e.match.test(name));
  if (!entry) {
    return undefined;
  }
  const note = entry.note;
  if (entry.weightBands) {
    const { bands, frequency, route, days } = entry.weightBands;
    const weight = patient.weightKg;
    let band: KenyaWeightBand | undefined;
    if (weight !== undefined) {
      band = [...bands].reverse().find((b) => weight >= b.minKg);
    } else if (!isChild(patient)) {
      // An adult without a recorded weight gets the top band
      band = bands[bands.length - 1];
    }
    if (!band) {
      return undefined;
    }
    return {
      doseValue: band.amount,
      doseUnit: band.unit,
      frequency,
      route,
      durationDays: days,
      basis: weight === undefined ? 'Adult dose (35 kg and over)' : `Weight band for ${weight} kg`,
      note,
    };
  }
  const months = patient.ageMonths ?? (patient.ageYears !== undefined ? patient.ageYears * 12 : undefined);
  if (isChild(patient) && entry.child) {
    const child = entry.child;
    if (child.minAgeMonths !== undefined && (months === undefined || months < child.minAgeMonths)) {
      return undefined;
    }
    let mg: number;
    let basis: string;
    if (child.ageDoses) {
      const byAge = months === undefined ? undefined : [...child.ageDoses].reverse().find((a) => months >= a.minMonths);
      if (!byAge) {
        return undefined;
      }
      mg = byAge.mg;
      basis = 'Child dose for age';
    } else if (child.mgPerKg !== undefined && patient.weightKg !== undefined) {
      mg = Math.min(child.mgPerKg * patient.weightKg, child.maxMg);
      basis = `Child: ${child.mgPerKg} mg/kg for ${patient.weightKg} kg${mg === child.maxMg ? ' (capped at the adult dose)' : ''}`;
    } else {
      return undefined;
    }
    const dose = toProductDose(round(mg, mg >= 100 ? 5 : 0.5), name);
    return { ...dose, frequency: child.frequency, route: child.route, durationDays: child.days, basis, note };
  }
  if (isChild(patient) && !entry.child) {
    return undefined;
  }
  const adult = entry.adult;
  if (!adult) {
    return undefined;
  }
  if (adult.mgPerKg !== undefined) {
    if (patient.weightKg === undefined) {
      return undefined;
    }
    const mg = round(adult.mgPerKg * patient.weightKg, 5);
    return {
      ...toProductDose(mg, name),
      frequency: adult.frequency,
      route: adult.route,
      durationDays: adult.days,
      basis: `${adult.mgPerKg} mg/kg for ${patient.weightKg} kg`,
      note,
    };
  }
  const mgUnits = { mg: 1, g: 1000, mcg: 0.001 } as Record<string, number | undefined>;
  const factor = mgUnits[adult.unit];
  const dose = factor ? toProductDose(adult.amount * factor, name) : { doseValue: adult.amount, doseUnit: adult.unit };
  return {
    ...dose,
    frequency: adult.frequency,
    route: adult.route,
    durationDays: adult.days,
    basis: 'Adult dose',
    note,
  };
}

/**
 * A warning for a dose that is probably a slip, such as 1000 tablets (meant as mg).
 * @param doseValue - The dose.
 * @param doseUnit - The unit.
 * @returns The warning, or undefined.
 */
export function getKenyaDoseWarning(doseValue: number | undefined, doseUnit: string): string | undefined {
  const unit = getKenyaDoseUnit(doseUnit);
  if (!doseValue || !unit?.countable) {
    return undefined;
  }
  const limit = { drop: 20, puff: 10, application: 5 }[unit.code] ?? 8;
  return doseValue > limit
    ? `${doseValue} ${unit.plural} per dose is unusually high. Did you mean ${doseValue} mg?`
    : undefined;
}
