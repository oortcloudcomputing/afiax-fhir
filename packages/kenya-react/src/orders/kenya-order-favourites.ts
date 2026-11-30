// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import type { KenyaOrderCategoryCode, MedplumClient } from '@medplum/core';
import { createReference, getReferenceString } from '@medplum/core';
import type { Basic, Coding } from '@medplum/fhirtypes';

/** Code system for a staff member's own preferences, each kept in a Basic resource they author. */
export const KenyaUserPreferenceSystem = 'https://afiax.africa/kenya/user-preference';
/** The Basic.code of a user's order favourites. */
export const KenyaOrderFavouritesCode = 'order-favourites';
/** Extension holding the favourites as JSON (Basic has no data element of its own). */
export const KenyaOrderFavouritesExtension = 'https://afiax.africa/fhir/StructureDefinition/kenya-order-favourites';
/** The most favourites kept, so the chip row stays short enough to scan. */
export const KenyaMaxOrderFavourites = 24;

/**
 * One saved order (Epic "preference list" entry): everything the order form needs to fill itself in.
 * The clinician still checks it and places it; CDS still runs on the medicine.
 */
export interface KenyaOrderFavourite {
  readonly category: KenyaOrderCategoryCode;
  readonly code: Coding;
  readonly priority?: string;
  readonly doseValue?: number;
  readonly doseUnit?: string;
  readonly frequency?: string;
  readonly route?: string;
  readonly durationDays?: number;
  /** Kept only when the prescriber typed it (it is worked out from the dose for countable units). */
  readonly quantity?: number;
  readonly dosageText?: string;
  readonly note?: string;
}

/**
 * The key that makes two favourites the same: category, code and dose.
 * @param favourite - The favourite.
 * @returns A key; saving a favourite with the same key replaces the old one.
 */
export function getKenyaOrderFavouriteKey(favourite: KenyaOrderFavourite): string {
  return [
    favourite.category,
    favourite.code.system ?? '',
    favourite.code.code ?? '',
    favourite.doseValue ?? '',
    favourite.doseUnit ?? '',
    favourite.frequency ?? '',
    favourite.route ?? '',
    favourite.durationDays ?? '',
  ].join('|');
}

/**
 * A short chip label: the name, and the dose for a medicine ("Amoxicillin 500 mg TDS 5 d").
 * @param favourite - The favourite.
 * @returns The label.
 */
export function formatKenyaOrderFavourite(favourite: KenyaOrderFavourite): string {
  const name = favourite.code.display ?? favourite.code.code ?? 'Order';
  const dose = [
    favourite.doseValue !== undefined
      ? `${favourite.doseValue}${favourite.doseUnit ? ` ${favourite.doseUnit}` : ''}`
      : '',
    favourite.frequency ?? '',
    favourite.durationDays ? `${favourite.durationDays} d` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return dose ? `${name} ${dose}` : name;
}

/**
 * Reads the favourites out of the Basic resource, skipping anything malformed.
 * @param basic - The user's favourites resource, if any.
 * @returns The favourites, most recently saved first.
 */
export function parseKenyaOrderFavourites(basic: Basic | undefined): KenyaOrderFavourite[] {
  const json = basic?.extension?.find((e) => e.url === KenyaOrderFavouritesExtension)?.valueString;
  if (!json) {
    return [];
  }
  try {
    const value = JSON.parse(json);
    return Array.isArray(value) ? value.filter((f) => typeof f?.category === 'string' && f?.code?.code) : [];
  } catch {
    return [];
  }
}

/**
 * Adds a favourite to the front of the list (replacing an identical one) and trims the list.
 * @param favourites - The current favourites.
 * @param favourite - The one to add.
 * @returns The new list.
 */
export function addKenyaOrderFavourite(
  favourites: readonly KenyaOrderFavourite[],
  favourite: KenyaOrderFavourite
): KenyaOrderFavourite[] {
  const key = getKenyaOrderFavouriteKey(favourite);
  return [favourite, ...favourites.filter((f) => getKenyaOrderFavouriteKey(f) !== key)].slice(
    0,
    KenyaMaxOrderFavourites
  );
}

/**
 * Removes a favourite.
 * @param favourites - The current favourites.
 * @param favourite - The one to remove.
 * @returns The new list.
 */
export function removeKenyaOrderFavourite(
  favourites: readonly KenyaOrderFavourite[],
  favourite: KenyaOrderFavourite
): KenyaOrderFavourite[] {
  const key = getKenyaOrderFavouriteKey(favourite);
  return favourites.filter((f) => getKenyaOrderFavouriteKey(f) !== key);
}

/**
 * Finds the signed-in user's favourites resource. Each staff role may read and write only the Basic
 * resources it authored (AccessPolicy `Basic?author=%profile`).
 * @param medplum - The client.
 * @returns The resource, or undefined when the user has saved none yet.
 */
export async function readKenyaOrderFavourites(medplum: MedplumClient): Promise<Basic | undefined> {
  const profile = medplum.getProfile();
  if (!profile) {
    return undefined;
  }
  return medplum.searchOne(
    'Basic',
    { code: `${KenyaUserPreferenceSystem}|${KenyaOrderFavouritesCode}`, author: getReferenceString(profile) },
    { cache: 'no-cache' }
  );
}

/**
 * Saves the favourites, creating the resource the first time.
 * @param medplum - The client.
 * @param existing - The resource read earlier, if any.
 * @param favourites - The new list.
 * @returns The saved resource.
 */
export async function saveKenyaOrderFavourites(
  medplum: MedplumClient,
  existing: Basic | undefined,
  favourites: readonly KenyaOrderFavourite[]
): Promise<Basic> {
  const profile = medplum.getProfile();
  const extension = [
    ...(existing?.extension?.filter((e) => e.url !== KenyaOrderFavouritesExtension) ?? []),
    { url: KenyaOrderFavouritesExtension, valueString: JSON.stringify(favourites) },
  ];
  if (existing?.id) {
    return medplum.updateResource<Basic>({ ...existing, extension });
  }
  return medplum.createResource<Basic>({
    resourceType: 'Basic',
    code: {
      coding: [{ system: KenyaUserPreferenceSystem, code: KenyaOrderFavouritesCode, display: 'Order favourites' }],
    },
    author: profile ? (createReference(profile) as Basic['author']) : undefined,
    extension,
  });
}
