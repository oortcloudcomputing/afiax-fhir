// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
//
// Front desk and cashier staff have no access to the clinical record (their AccessPolicy has no
// clinical types). The server refuses those reads and writes; these checks keep the screens from
// offering clinical panels, so those roles never meet "Forbidden" or an order form they cannot use.

import type { MedplumClient } from '@medplum/core';
import { AccessPolicyInteraction, accessPolicySupportsInteraction } from '@medplum/core';

/**
 * Whether the signed-in user may read the clinical record (diagnoses, orders, notes).
 * @param medplum - The client.
 * @returns True for clinical roles and for users without an AccessPolicy (admins).
 */
export function canReadClinicalRecord(medplum: MedplumClient): boolean {
  const policy = medplum.getAccessPolicy();
  return !policy || accessPolicySupportsInteraction(policy, AccessPolicyInteraction.SEARCH, 'Condition');
}

/**
 * Whether the signed-in user may search a resource type (so screens skip what the role cannot read).
 * @param medplum - The client.
 * @param resourceType - The resource type.
 * @returns True when allowed, or for users without an AccessPolicy.
 */
export function canSearch(medplum: MedplumClient, resourceType: string): boolean {
  const policy = medplum.getAccessPolicy();
  return !policy || accessPolicySupportsInteraction(policy, AccessPolicyInteraction.SEARCH, resourceType as never);
}
