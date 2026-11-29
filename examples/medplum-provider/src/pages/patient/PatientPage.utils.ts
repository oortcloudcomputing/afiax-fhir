// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { AccessPolicyInteraction, accessPolicySupportsInteraction } from '@medplum/core';
import type { AccessPolicy, Patient, ProjectMembership, ResourceType } from '@medplum/fhirtypes';
import { hasDoseSpotIdentifier } from '../../components/utils';

export function patientPathPrefix(patientId: string): string {
  return `/Patient/${patientId}`;
}

export function prependPatientPath(patient: Patient | undefined, path: string): string {
  if (patient?.id) {
    return `${patientPathPrefix(patient.id)}${!path.startsWith('/') ? '/' : ''}${path}`;
  }

  return path;
}

export function formatPatientPageTabUrl(patientId: string, tab: PatientPageTabInfo): string {
  return `${patientPathPrefix(patientId)}/${tab.url.replace('%patient.id', patientId)}`;
}

export type PatientPageTabInfo = {
  id: string;
  url: string;
  label: string;
};

export function getPatientPageTabOrThrow(tabId: string): PatientPageTabInfo {
  const result = PatientPageTabs.find((tab) => tab.id === tabId);

  if (!result) {
    throw new Error(`Could not find patient page tab with id ${tabId}`);
  }
  return result;
}

/**
 * Returns the patient page tabs filtered based on user permissions.
 * Currently filters out the DoseSpot tab if the user doesn't have DoseSpot access.
 * @param membership - The current user's project membership.
 * @param isKenya - Whether the project uses the Kenya country pack (adds the Kenya tabs, drops DoseSpot).
 * @param accessPolicy - The user's access policy; tabs for record types it denies are left out, so
 * staff never meet a "Forbidden" tab. Undefined (admins) shows every tab.
 * @returns Filtered array of patient page tabs.
 */
export function getPatientPageTabs(
  membership: ProjectMembership | undefined,
  isKenya = false,
  accessPolicy?: AccessPolicy
): PatientPageTabInfo[] {
  // DoseSpot is US e-prescribing; Kenya projects get the Kenya tabs instead
  const hasDoseSpot = !isKenya && hasDoseSpotIdentifier(membership);
  const tabs = isKenya
    ? // Kenya: the clinical summary comes first, after the timeline (UX baseline: it was the 12th tab)
      [PatientPageTabs[0], ...KenyaPatientPageTabs, ...PatientPageTabs.slice(1)]
    : PatientPageTabs;
  return tabs.filter(
    (tab) => (tab.id !== 'dosespot' || hasDoseSpot) && (!accessPolicy || isTabAllowed(tab.id, accessPolicy))
  );
}

/** The record type each tab reads ('edit' writes the Patient). Tabs not listed are always shown. */
const TabResourceTypes: Record<string, ResourceType> = {
  encounter: 'Encounter',
  tasks: 'Task',
  meds: 'MedicationRequest',
  labs: 'ServiceRequest',
  devices: 'Device',
  documentreference: 'DocumentReference',
  careplan: 'CarePlan',
  message: 'Communication',
  'kenya-summary': 'AllergyIntolerance',
  'kenya-immunizations': 'Immunization',
};

function isTabAllowed(tabId: string, accessPolicy: AccessPolicy): boolean {
  if (tabId === 'edit') {
    return accessPolicySupportsInteraction(accessPolicy, AccessPolicyInteraction.UPDATE, 'Patient');
  }
  const resourceType = TabResourceTypes[tabId];
  return !resourceType || accessPolicySupportsInteraction(accessPolicy, AccessPolicyInteraction.SEARCH, resourceType);
}

/** Kenya projects: the clinical summary, vaccinations and national records (DHA identity, Shared Health Record). */
export const KenyaPatientPageTabs: PatientPageTabInfo[] = [
  { id: 'kenya-summary', url: 'kenya-summary', label: 'Clinical summary' },
  { id: 'kenya-immunizations', url: 'kenya-immunizations', label: 'Vaccinations' },
  { id: 'kenya-national', url: 'kenya-national', label: 'National records' },
];

export const PatientPageTabs: PatientPageTabInfo[] = [
  { id: 'timeline', url: '', label: 'Timeline' },
  { id: 'edit', url: 'edit', label: 'Edit' },
  {
    id: 'encounter',
    url: 'Encounter?_count=20&_fields=_lastUpdated,period,status,serviceType&_sort=-_lastUpdated&patient=%patient.id',
    label: 'Visits',
  },
  {
    id: 'tasks',
    url: 'Task',
    label: 'Tasks',
  },
  {
    id: 'meds',
    url: 'MedicationRequest?_fields=medication[x],intent,status&_offset=0&_sort=-_lastUpdated&patient=%patient.id',
    label: 'Meds',
  },
  { id: 'dosespot', url: 'dosespot', label: 'DoseSpot' },
  {
    id: 'labs',
    url: 'ServiceRequest',
    label: 'Labs',
  },
  {
    id: 'devices',
    url: 'Device?_fields=manufacturer,deviceName,status,distinctIdentifier,serialNumber&_offset=0&_sort=-_lastUpdated&patient=%patient.id',
    label: 'Devices',
  },
  {
    id: 'documentreference',
    url: 'DocumentReference?_fields=_lastUpdated,category,type,status,author&_offset=0&_sort=-_lastUpdated&patient=%patient.id',
    label: 'Documents',
  },
  {
    id: 'careplan',
    url: 'CarePlan?_fields=_lastUpdated,status,intent,category,period&_sort=-_lastUpdated&patient=%patient.id',
    label: 'Care Plans',
  },
  { id: 'message', url: 'Communication', label: 'Messages' },
  { id: 'export', url: 'export', label: 'Export' },
];
