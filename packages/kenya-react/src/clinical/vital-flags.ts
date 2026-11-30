// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
//
// Colour flags for vital signs on screen: normal, abnormal (amber) or critical (red).
// Adults follow NEWS2 (Royal College of Physicians, 2017): a parameter scoring 1-2 is abnormal and
// one scoring 3 is critical; blood pressure adds the ISH 2020 hypertension bands (140/90 high,
// 180/110 severe). Children follow WHO IMCI/ETAT: fast breathing by age, SpO2 below 90% as an
// emergency sign, and MUAC for acute malnutrition (6-59 months).

import type { KenyaVitalSign } from '@medplum/core';

export type KenyaVitalLevel = 'normal' | 'abnormal' | 'critical';

export interface KenyaVitalFlag {
  readonly level: KenyaVitalLevel;
  /** Short reason, e.g. "High fever" or "Fast breathing". */
  readonly label?: string;
}

const normal: KenyaVitalFlag = { level: 'normal' };
const abnormal = (label: string): KenyaVitalFlag => ({ level: 'abnormal', label });
const critical = (label: string): KenyaVitalFlag => ({ level: 'critical', label });

/**
 * Flags one vital-sign reading.
 * @param key - The vital sign.
 * @param value - The reading.
 * @param ageMonths - The patient's age in months (children use child limits); undefined for an adult.
 * @returns The flag, or undefined when the reading is not judged (weight, height, child BP or pulse).
 */
export function getKenyaVitalFlag(
  key: KenyaVitalSign['key'],
  value: number | undefined,
  ageMonths?: number
): KenyaVitalFlag | undefined {
  if (value === undefined || Number.isNaN(value)) {
    return undefined;
  }
  const child = ageMonths !== undefined && ageMonths < 12 * 12;
  switch (key) {
    case 'temperature':
      if (value <= 35) {
        return critical('Hypothermia');
      }
      if (value >= 39.1) {
        return critical('High fever');
      }
      if (value <= 36 || value >= 38.1) {
        return abnormal(value >= 38.1 ? 'Fever' : 'Low temperature');
      }
      return normal;
    case 'oxygenSaturation':
      if (value < (child ? 90 : 92)) {
        return critical('Low oxygen');
      }
      return value < (child ? 95 : 96) ? abnormal('Low oxygen') : normal;
    case 'respiratoryRate':
      if (child) {
        // WHO fast breathing: 60 under 2 months, 50 to 12 months, 40 to 5 years, 30 after
        const fast = [60, 50, 40, 30][[2, 12, 60, Infinity].findIndex((m) => ageMonths < m)];
        if (value >= fast + 10) {
          return critical('Very fast breathing');
        }
        return value >= fast ? abnormal('Fast breathing') : normal;
      }
      if (value <= 8 || value >= 25) {
        return critical(value <= 8 ? 'Slow breathing' : 'Fast breathing');
      }
      return value <= 11 || value >= 21 ? abnormal(value <= 11 ? 'Slow breathing' : 'Fast breathing') : normal;
    case 'pulse':
      if (child) {
        return undefined;
      }
      if (value <= 40 || value >= 131) {
        return critical(value <= 40 ? 'Slow pulse' : 'Fast pulse');
      }
      return value <= 50 || value >= 91 ? abnormal(value <= 50 ? 'Slow pulse' : 'Fast pulse') : normal;
    case 'systolic':
      if (child) {
        return undefined;
      }
      if (value <= 90 || value >= 180) {
        return critical(value <= 90 ? 'Low blood pressure' : 'Severe hypertension');
      }
      return value <= 100 || value >= 140
        ? abnormal(value <= 100 ? 'Low blood pressure' : 'High blood pressure')
        : normal;
    case 'diastolic':
      if (child) {
        return undefined;
      }
      if (value >= 110) {
        return critical('Severe hypertension');
      }
      return value >= 90 ? abnormal('High blood pressure') : normal;
    case 'muac':
      if (ageMonths === undefined || ageMonths < 6 || ageMonths >= 60) {
        return undefined;
      }
      if (value < 11.5) {
        return critical('Severe acute malnutrition');
      }
      return value < 12.5 ? abnormal('Moderate acute malnutrition') : normal;
    default:
      return undefined;
  }
}

/**
 * The worse of two flags (for a blood pressure reading).
 * @param a - A flag.
 * @param b - Another flag.
 * @returns The more severe one.
 */
export function worseKenyaVitalFlag(
  a: KenyaVitalFlag | undefined,
  b: KenyaVitalFlag | undefined
): KenyaVitalFlag | undefined {
  const rank = { normal: 0, abnormal: 1, critical: 2 };
  if (!a) {
    return b;
  }
  if (!b) {
    return a;
  }
  return rank[b.level] > rank[a.level] ? b : a;
}
