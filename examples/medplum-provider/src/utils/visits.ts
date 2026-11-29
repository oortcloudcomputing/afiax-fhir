// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
//
// Kenya outpatient visit flow (UX Wave A): front desk checks the patient in, the nurse triages and
// sends them on, the clinician sees them and finishes the visit. Each step is an Encounter.status:
//   planned (booked) → arrived (waiting for triage) → triaged (waiting for clinician)
//   → in-progress (with clinician) → finished.
import type { MedplumClient, WithId } from '@medplum/core';
import { createReference } from '@medplum/core';
import type { ClinicalImpression, Encounter, Patient } from '@medplum/fhirtypes';
import { getKenyaVisitType } from '@medplum/kenya-react';

export type VisitStatus = 'planned' | 'arrived' | 'triaged' | 'in-progress';

/** The statuses of a visit that is still open (shown on the visit board). */
export const OpenVisitStatuses: VisitStatus[] = ['planned', 'arrived', 'triaged', 'in-progress'];

export interface VisitStage {
  readonly status: VisitStatus;
  /** What the board calls a patient at this stage. */
  readonly label: string;
  readonly color: string;
  /** The step that moves the visit on, and the roles that may take it (undefined: any role). */
  readonly next?: { readonly label: string; readonly status: Encounter['status']; readonly roles: string[] };
}

export const VisitStages: readonly VisitStage[] = [
  {
    status: 'planned',
    label: 'Booked',
    color: 'gray',
    next: { label: 'Check in', status: 'arrived', roles: ['front-desk', 'nurse', 'clinician', 'facility-admin'] },
  },
  {
    status: 'arrived',
    label: 'Waiting for triage',
    color: 'orange',
    next: { label: 'Send to clinician', status: 'triaged', roles: ['nurse', 'clinician', 'facility-admin'] },
  },
  {
    status: 'triaged',
    label: 'Waiting for clinician',
    color: 'blue',
    next: { label: 'Start consultation', status: 'in-progress', roles: ['clinician', 'facility-admin'] },
  },
  {
    status: 'in-progress',
    label: 'With clinician',
    color: 'green',
    next: { label: 'Finish visit', status: 'finished', roles: ['clinician', 'facility-admin'] },
  },
];

export function getVisitStage(status: Encounter['status'] | undefined): VisitStage | undefined {
  return VisitStages.find((s) => s.status === status);
}

/**
 * Whether a staff role may take a visit's next step. Staff without a Kenya role (project owners,
 * admins) may take every step; the server's AccessPolicy still decides.
 * @param stage - The visit's stage.
 * @param role - The Kenya staff role code, if any.
 * @returns True when the role may move the visit on.
 */
export function canTakeNextStep(stage: VisitStage, role: string | undefined): boolean {
  return !!stage.next && (!role || stage.next.roles.includes(role));
}

/** Outpatient class (HL7 v3 ActCode AMB). */
export const AmbulatoryClass = {
  system: 'http://terminology.hl7.org/CodeSystem/v3-ActCode',
  code: 'AMB',
  display: 'ambulatory',
};

/**
 * Checks a patient in: opens an outpatient visit waiting for triage.
 * @param medplum - The Medplum client.
 * @param patient - The patient.
 * @param now - The check-in time (defaults to now).
 * @returns The new Encounter.
 */
export async function checkInPatient(
  medplum: MedplumClient,
  patient: Patient,
  now = new Date()
): Promise<WithId<Encounter>> {
  const start = now.toISOString();
  const type = getKenyaVisitType('OPD-VISIT');
  return medplum.createResource<Encounter>({
    resourceType: 'Encounter',
    status: 'arrived',
    statusHistory: [{ status: 'arrived', period: { start } }],
    class: AmbulatoryClass,
    ...(type ? { type: [type] } : {}),
    subject: createReference(patient),
    period: { start },
  });
}

/**
 * Moves a visit to its next status, closing the current status' history entry. Starting the
 * consultation also opens the clinician's note (a ClinicalImpression) when the visit has none.
 * @param medplum - The Medplum client.
 * @param encounter - The visit.
 * @param status - The new status.
 * @param now - The time of the change (defaults to now).
 * @returns The updated Encounter.
 */
export async function moveVisit(
  medplum: MedplumClient,
  encounter: WithId<Encounter>,
  status: Encounter['status'],
  now = new Date()
): Promise<WithId<Encounter>> {
  const at = now.toISOString();
  const history = [
    ...(encounter.statusHistory ?? []).map((h) =>
      h.status === encounter.status && !h.period.end ? { ...h, period: { ...h.period, end: at } } : h
    ),
    { status, period: { start: at } },
  ];
  const updated = await medplum.updateResource<Encounter>({
    ...encounter,
    status,
    statusHistory: history,
    period: { ...encounter.period, start: encounter.period?.start ?? at, ...(status === 'finished' ? { end: at } : {}) },
  });

  if (status === 'in-progress' && encounter.subject) {
    const note = await medplum.searchOne('ClinicalImpression', { encounter: `Encounter/${encounter.id}` });
    if (!note) {
      await medplum.createResource<ClinicalImpression>({
        resourceType: 'ClinicalImpression',
        status: 'in-progress',
        description: 'Consultation',
        subject: encounter.subject,
        encounter: createReference(encounter),
        date: at,
      });
    }
  }
  return updated;
}

/**
 * How long the patient has waited at the current stage, e.g. "12 min" or "1 h 05 min".
 * @param encounter - The visit.
 * @param now - The time to measure to.
 * @returns The waiting time, or an empty string when unknown.
 */
export function formatWaitingTime(encounter: Encounter, now = new Date()): string {
  const current = [...(encounter.statusHistory ?? [])].reverse().find((h) => h.status === encounter.status);
  const since = current?.period.start ?? encounter.period?.start;
  if (!since) {
    return '';
  }
  const minutes = Math.max(0, Math.floor((now.getTime() - new Date(since).getTime()) / 60000));
  if (minutes < 60) {
    return `${minutes} min`;
  }
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

/**
 * Whether a visit belongs on today's board: every visit already in the building, and booked
 * visits for today only.
 * @param encounter - The visit.
 * @param now - Today.
 * @returns True when the board shows it.
 */
export function isOnTodaysBoard(encounter: Encounter, now = new Date()): boolean {
  if (encounter.status !== 'planned') {
    return OpenVisitStatuses.includes(encounter.status as VisitStatus);
  }
  const start = encounter.period?.start;
  return !!start && new Date(start).toDateString() === now.toDateString();
}
