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
  const tabs = isKenya ? getKenyaChartTabs() : PatientPageTabs;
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
  vitals: 'Observation',
};

/** Tabs that show clinical detail through types every role reads (order Tasks name the medicine or test). */
const ClinicalOnlyTabs = new Set(['tasks']);

function isTabAllowed(tabId: string, accessPolicy: AccessPolicy): boolean {
  if (
    ClinicalOnlyTabs.has(tabId) &&
    !accessPolicySupportsInteraction(accessPolicy, AccessPolicyInteraction.SEARCH, 'Condition')
  ) {
    return false;
  }
  if (tabId === 'edit') {
    return accessPolicySupportsInteraction(accessPolicy, AccessPolicyInteraction.UPDATE, 'Patient');
  }
  const resourceType = TabResourceTypes[tabId];
  return !resourceType || accessPolicySupportsInteraction(accessPolicy, AccessPolicyInteraction.SEARCH, resourceType);
}

/**
 * Kenya chart menu (UX phase 2, KenyaEMR 3 layout): the sections of the left menu and the pages in
 * each, by tab id. Summary opens first; the old Clinical summary tab is part of it.
 */
export const KenyaChartSections: { title: string; ids: string[] }[] = [
  {
    title: 'Chart',
    ids: ['summary', 'encounter', 'vitals', 'meds', 'labs', 'kenya-immunizations', 'documentreference', 'careplan'],
  },
  { title: 'Work', ids: ['tasks', 'message'] },
  { title: 'Record', ids: ['kenya-national', 'timeline', 'edit', 'export'] },
];

/** Staff words for the chart pages (Kenya). */
const KenyaChartLabels: Record<string, string> = {
  encounter: 'Visits',
  meds: 'Medicines',
  labs: 'Results and orders',
  documentreference: 'Documents',
  careplan: 'Care plans',
  message: 'Messages',
  edit: 'Edit details',
};

/**
 * The Kenya chart's pages, in menu order.
 * @returns The pages, labelled in staff words.
 */
export function getKenyaChartTabs(): PatientPageTabInfo[] {
  const all = [...KenyaPatientPageTabs, ...PatientPageTabs];
  return KenyaChartSections.flatMap((section) =>
    section.ids.flatMap((id) => {
      const tab = all.find((t) => t.id === id);
      // The chart opens on Summary, so the timeline gets its own address
      const url = id === 'timeline' ? 'timeline' : tab?.url;
      return tab && url !== undefined ? [{ ...tab, url, label: KenyaChartLabels[id] ?? tab.label }] : [];
    })
  );
}

/** Kenya projects: the clinical summary, vaccinations and national records (DHA identity, Shared Health Record). */
export const KenyaPatientPageTabs: PatientPageTabInfo[] = [
  { id: 'summary', url: 'summary', label: 'Summary' },
  { id: 'vitals', url: 'vitals', label: 'Vitals' },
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
