// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { calculateAge } from '@medplum/core';

/**
 * A patient's age the way Kenyan clinical staff write it: "36 y" from 2 years, "14 mo" under 2,
 * "9 d" under a month (instead of calculateAgeString's zero-padded "036Y").
 * @param birthDate - The birth date (YYYY-MM-DD).
 * @param now - Today (for tests).
 * @returns The age, or an empty string without a valid birth date.
 */
export function formatKenyaAge(birthDate: string | undefined, now = new Date()): string {
  if (!birthDate || Number.isNaN(new Date(birthDate).getTime())) {
    return '';
  }
  const { years, months, days } = calculateAge(birthDate, now.toISOString().slice(0, 10));
  if (years >= 2) {
    return `${years} y`;
  }
  if (months >= 1) {
    return `${months} mo`;
  }
  return `${days} d`;
}
