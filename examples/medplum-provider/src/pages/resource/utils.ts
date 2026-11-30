// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import type { ResourceType } from '@medplum/fhirtypes';

export const RESOURCE_PROFILE_URLS: Partial<Record<ResourceType, string>> = {
  Patient: 'http://hl7.org/fhir/us/core/StructureDefinition/us-core-patient',
  ServiceRequest: 'http://medplum.com/StructureDefinition/medplum-provider-lab-procedure-servicerequest',
  Device: 'http://hl7.org/fhir/us/core/StructureDefinition/us-core-implantable-device',
};

/**
 * The profile a resource form uses. Kenya projects follow DHA's Kenya Core, so US Core profiles
 * (not loaded there) are left out and the form uses the base FHIR resource.
 * @param resourceType - The resource type.
 * @param isKenya - Whether the project uses the Kenya country pack.
 * @returns The profile URL, if any.
 */
export function getResourceProfileUrl(resourceType: ResourceType | undefined, isKenya: boolean): string | undefined {
  const url = resourceType ? RESOURCE_PROFILE_URLS[resourceType] : undefined;
  return isKenya && url?.includes('/us/core/') ? undefined : url;
}
