// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
import type { PatientSummarySectionConfig } from '@medplum/react';
import { createPharmaciesSection, getDefaultSections } from '@medplum/react';
import { DoseSpotPharmacyDialog } from './DoseSpotPharmacyDialog';

/**
 * Returns the default patient summary sections, with the DoseSpot dialog for choosing a pharmacy.
 * @param onRequestLabs - Optional handler for the button that orders labs.
 * @returns The sections.
 */
export function getDoseSpotSections(onRequestLabs?: () => void): PatientSummarySectionConfig[] {
  return getDefaultSections(onRequestLabs).map((section) =>
    section.key === 'pharmacies' ? createPharmaciesSection(DoseSpotPharmacyDialog) : section
  );
}
