// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
//
// Data helpers for the Kenya patient chart (UX phase 2: KenyaEMR 3 layout, Material 3 rules).
import type { KenyaVitalSign } from '@medplum/core';
import {
  AccessPolicyInteraction,
  accessPolicySupportsInteraction,
  calculateAge,
  formatHumanName,
  KenyaBloodPressurePanelLoinc,
  KenyaVitalSigns,
} from '@medplum/core';
import type { AccessPolicy, AllergyIntolerance, Observation, Patient, ResourceType } from '@medplum/fhirtypes';
import type { KenyaVitalFlag } from '@medplum/kenya-react';
import { getKenyaVitalFlag, worseKenyaVitalFlag } from '@medplum/kenya-react';

const LOINC = 'http://loinc.org';

/**
 * Whether the signed-in user may search a record type. Admins (no policy) may search everything.
 * @param policy - The user's access policy.
 * @param resourceType - The record type.
 * @returns True when the type may be read.
 */
export function canRead(policy: AccessPolicy | undefined, resourceType: ResourceType): boolean {
  return !policy || accessPolicySupportsInteraction(policy, AccessPolicyInteraction.SEARCH, resourceType);
}

/**
 * Whether the signed-in user may create a record type.
 * @param policy - The user's access policy.
 * @param resourceType - The record type.
 * @returns True when the type may be created.
 */
export function canCreate(policy: AccessPolicy | undefined, resourceType: ResourceType): boolean {
  return !policy || accessPolicySupportsInteraction(policy, AccessPolicyInteraction.CREATE, resourceType);
}

/**
 * The patient's age for the banner: years from 2, months under 2, days under 1 month.
 * @param birthDate - The birth date.
 * @param now - Today (for tests).
 * @returns For example "34 y", "18 mo" or "12 d".
 */
export function formatAge(birthDate: string | undefined, now?: string): string | undefined {
  if (!birthDate) {
    return undefined;
  }
  const { years, months, days } = calculateAge(birthDate, now);
  if (years >= 2) {
    return `${years} y`;
  }
  return months >= 1 ? `${months} mo` : `${days} d`;
}

export function patientDisplayName(patient: Patient): string {
  return patient.name?.[0] ? formatHumanName(patient.name[0]) : 'Unnamed patient';
}

export function patientInitials(patient: Patient): string {
  const name = patient.name?.[0];
  const letters = [name?.given?.[0]?.[0], name?.family?.[0]].filter(Boolean).join('');
  return letters.toUpperCase() || '?';
}

/** Identifier labels the banner shows, in order, by system fragment. */
const IdentifierLabels: [string, string][] = [
  ['client-registry', 'CR'],
  ['sha-number', 'SHA'],
  ['national-id', 'ID'],
  ['birth-certificate', 'Birth cert.'],
  ['passport', 'Passport'],
];

/**
 * The patient's identifiers for the banner, labelled for staff (CR number, SHA, national ID, ...).
 * @param patient - The patient.
 * @returns Up to three labelled identifiers.
 */
export function bannerIdentifiers(patient: Patient): { label: string; value: string }[] {
  const result: { label: string; value: string }[] = [];
  for (const [fragment, label] of IdentifierLabels) {
    const id = patient.identifier?.find((i) => i.system?.toLowerCase().includes(fragment) && i.value);
    if (id?.value) {
      result.push({ label, value: id.value });
    }
  }
  return result.slice(0, 3);
}

export function isActiveAllergy(allergy: AllergyIntolerance): boolean {
  const status = allergy.clinicalStatus?.coding?.[0]?.code;
  const verification = allergy.verificationStatus?.coding?.[0]?.code;
  return (!status || status === 'active') && verification !== 'refuted' && verification !== 'entered-in-error';
}

export function allergyName(allergy: AllergyIntolerance): string {
  return allergy.code?.text ?? allergy.code?.coding?.[0]?.display ?? 'Unnamed allergy';
}

const ShortVitalLabels: Record<string, string> = {
  temperature: 'Temp',
  pulse: 'Pulse',
  respiratoryRate: 'Resp. rate',
  oxygenSaturation: 'SpO₂',
  weight: 'Weight',
  height: 'Height',
  muac: 'MUAC',
};

/** The vital signs the chart shows, in the order a nurse reads them. */
export const VitalColumns: { key: string; label: string; loinc: string; unit: string }[] = [
  { key: 'bp', label: 'BP', loinc: KenyaBloodPressurePanelLoinc, unit: 'mmHg' },
  ...KenyaVitalSigns.filter((v) => v.key !== 'systolic' && v.key !== 'diastolic').map((v) => ({
    key: v.key,
    label: ShortVitalLabels[v.key] ?? v.display,
    loinc: v.loinc,
    unit: v.unit,
  })),
];

/** LOINC codes to search for every vital sign the chart shows (BP is a panel with two components). */
export const VitalSearchCodes = VitalColumns.map((c) => `${LOINC}|${c.loinc}`).join(',');

function loincOf(obs: Observation): string | undefined {
  return obs.code?.coding?.find((c) => c.system === LOINC)?.code;
}

/**
 * Formats one vital-sign reading, e.g. "120/80" for a BP panel or "37.2" for a temperature.
 * @param obs - The Observation.
 * @returns The value without unit, or undefined when it has none.
 */
export function formatVitalValue(obs: Observation): string | undefined {
  if (loincOf(obs) === KenyaBloodPressurePanelLoinc) {
    const part = (code: string): number | undefined =>
      obs.component?.find((c) => c.code.coding?.some((x) => x.code === code))?.valueQuantity?.value;
    const sys = part('8480-6');
    const dia = part('8462-4');
    return sys === undefined && dia === undefined ? undefined : `${sys ?? '?'}/${dia ?? '?'}`;
  }
  const value = obs.valueQuantity?.value;
  return value === undefined ? undefined : String(value);
}

export interface VitalsRow {
  /** When the readings were taken (minute precision groups one set of readings). */
  readonly time: string;
  readonly values: Record<string, string>;
}

/**
 * Groups vital-sign Observations into rows, one per set of readings (same minute), newest first.
 * @param observations - The patient's vital-sign Observations.
 * @returns The rows.
 */
export function groupVitals(observations: Observation[]): VitalsRow[] {
  const rows = new Map<string, { time: string; values: Record<string, string> }>();
  for (const obs of observations) {
    const time = obs.effectiveDateTime ?? obs.issued ?? obs.meta?.lastUpdated;
    const column = VitalColumns.find((c) => c.loinc === loincOf(obs));
    const value = formatVitalValue(obs);
    if (!time || !column || value === undefined) {
      continue;
    }
    // Readings taken in the same minute are one set
    const minute = new Date(time).toISOString().slice(0, 16);
    const row = rows.get(minute) ?? { time, values: {} };
    row.values[column.key] ??= value;
    rows.set(minute, row);
  }
  return [...rows.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([, row]) => row);
}

/**
 * The latest reading of each vital sign, whenever it was taken.
 * @param observations - The patient's vital-sign Observations.
 * @returns The latest value and time per vital sign key.
 */
export function latestVitals(observations: Observation[]): Record<string, { value: string; time: string }> {
  const latest: Record<string, { value: string; time: string }> = {};
  for (const row of groupVitals(observations)) {
    for (const [key, value] of Object.entries(row.values)) {
      latest[key] ??= { value, time: row.time };
    }
  }
  return latest;
}

/**
 * Flags a displayed vital-sign value: "37.2" for one reading, "150/95" for blood pressure.
 * @param key - The vital column key ('bp' for blood pressure).
 * @param text - The value as shown.
 * @param ageMonths - The patient's age in months when a child; undefined for an adult.
 * @returns The flag, or undefined when the reading is not judged.
 */
export function flagVitalText(key: string, text: string | undefined, ageMonths?: number): KenyaVitalFlag | undefined {
  if (!text) {
    return undefined;
  }
  if (key === 'bp') {
    const [sys, dia] = text.split('/').map(Number);
    return worseKenyaVitalFlag(
      getKenyaVitalFlag('systolic', sys, ageMonths),
      getKenyaVitalFlag('diastolic', dia, ageMonths)
    );
  }
  return getKenyaVitalFlag(key as KenyaVitalSign['key'], Number(text), ageMonths);
}

/**
 * A child's age in months for vital-sign limits (undefined for adults and unknown ages).
 * @param birthDate - The birth date.
 * @returns Months under 12 years, else undefined.
 */
export function childAgeMonths(birthDate: string | undefined): number | undefined {
  if (!birthDate) {
    return undefined;
  }
  const { months } = calculateAge(birthDate);
  return months < 144 ? months : undefined;
}

/** Mantine colours for each vital level. */
export const VitalLevelColors = { normal: undefined, abnormal: 'orange', critical: 'red' } as const;
