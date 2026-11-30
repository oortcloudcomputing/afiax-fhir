// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
//
// Kenya outpatient visit flow (UX Wave A): front desk checks the patient in, the nurse triages and
// sends them on, the clinician sees them and finishes the visit. Each step is an Encounter.status:
//   planned (booked) → arrived (waiting for triage) → triaged (waiting for clinician)
//   → in-progress (with clinician) → finished.
import type { MedplumClient, WithId } from '@medplum/core';
import { createReference, formatHumanName } from '@medplum/core';
import type { Bundle, ClinicalImpression, Encounter, Organization, Patient, Reference } from '@medplum/fhirtypes';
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
    next: { label: 'Triage', status: 'triaged', roles: ['nurse', 'clinician', 'facility-admin'] },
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

const ParticipationTypeSystem = 'http://terminology.hl7.org/CodeSystem/v3-ParticipationType';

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
  const facility = await findVisitFacility(medplum);
  return medplum.createResource<Encounter>({
    resourceType: 'Encounter',
    status: 'arrived',
    statusHistory: [{ status: 'arrived', period: { start } }],
    class: AmbulatoryClass,
    ...(type ? { type: [type] } : {}),
    subject: createReference(patient),
    // The facility (Encounter.serviceProvider) issues the bill and makes the SHA claim
    ...(facility ? { serviceProvider: facility } : {}),
    period: { start },
  });
}

/** Facility Organizations carry their Kenya Master Facility List (MFL) code. */
const MflCodeSystem = 'https://afiax.africa/kenya/identifier/mfl-code';

/**
 * The facility a new visit belongs to: the signed-in practitioner's facility (PractitionerRole),
 * else the project's only facility. Undefined when that cannot be decided.
 * @param medplum - The Medplum client.
 * @returns A reference to the facility Organization.
 */
export async function findVisitFacility(medplum: MedplumClient): Promise<Reference<Organization> | undefined> {
  const facilities = await medplum
    .searchResources('Organization', { identifier: `${MflCodeSystem}|`, _count: '20' })
    .catch(() => []);
  if (facilities.length === 0) {
    return undefined;
  }
  const profile = medplum.getProfile();
  if (facilities.length > 1 && profile?.resourceType === 'Practitioner') {
    const roles = await medplum
      .searchResources('PractitionerRole', { practitioner: `Practitioner/${profile.id}`, _count: '20' })
      .catch(() => []);
    const mine = facilities.find((f) => roles.some((r) => r.organization?.reference === `Organization/${f.id}`));
    if (mine) {
      return { reference: `Organization/${mine.id}`, display: mine.name };
    }
    return undefined;
  }
  return { reference: `Organization/${facilities[0].id}`, display: facilities[0].name };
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
  // Starting the consultation records who is seeing the patient (the tracking board shows it)
  const profile = medplum.getProfile();
  const profileRef = profile?.resourceType === 'Practitioner' ? `Practitioner/${profile.id}` : undefined;
  const joins =
    status === 'in-progress' &&
    profileRef &&
    !encounter.participant?.some((p) => p.individual?.reference === profileRef);
  const participant = joins
    ? [
        ...(encounter.participant ?? []),
        {
          type: [{ coding: [{ system: ParticipationTypeSystem, code: 'PPRF', display: 'primary performer' }] }],
          individual: { reference: profileRef, display: formatHumanName(profile?.name?.[0] ?? {}) || undefined },
        },
      ]
    : encounter.participant;
  const updated = await medplum.updateResource<Encounter>({
    ...encounter,
    status,
    statusHistory: history,
    participant,
    period: {
      ...encounter.period,
      start: encounter.period?.start ?? at,
      ...(status === 'finished' ? { end: at } : {}),
    },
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
    return OpenVisitStatuses.includes(encounter.status as VisitStatus) && !isStaleVisit(encounter, now);
  }
  const start = encounter.period?.start;
  return !!start && new Date(start).toDateString() === now.toDateString();
}

/** An outpatient visit still open this long after it started was left open by mistake. */
export const StaleVisitHours = 24;

/**
 * Whether an open visit was left open from an earlier day (started more than 24 hours ago). Such
 * visits leave the boards, so a forgotten visit does not sit "with clinician" for days.
 * @param encounter - The visit.
 * @param now - The time now.
 * @returns True when the visit is stale.
 */
export function isStaleVisit(encounter: Encounter, now = new Date()): boolean {
  if (encounter.status === 'planned' || !OpenVisitStatuses.includes(encounter.status as VisitStatus)) {
    return false;
  }
  const start = encounter.period?.start ?? encounter.statusHistory?.[0]?.period.start;
  return !!start && now.getTime() - new Date(start).getTime() > StaleVisitHours * 3600_000;
}

/**
 * Triage priority (UX phase 2, nurse triage). Kenya's outpatient triage uses three colours; children
 * are triaged with ETAT (emergency signs first). Stored as Encounter.priority (HL7 v3 ActPriority).
 */
export interface TriagePriority {
  readonly code: 'EM' | 'UR' | 'R';
  readonly label: string;
  readonly color: 'red' | 'yellow' | 'green';
  /** What the nurse looks for, shown under the choice. */
  readonly hint: string;
  /** Board order: emergency first. */
  readonly rank: number;
}

export const ActPrioritySystem = 'http://terminology.hl7.org/CodeSystem/v3-ActPriority';

export const TriagePriorities: readonly TriagePriority[] = [
  {
    code: 'EM',
    label: 'Emergency',
    color: 'red',
    hint: 'Blocked airway or not breathing, shock, coma, convulsions, severe dehydration: see now',
    rank: 0,
  },
  {
    code: 'UR',
    label: 'Priority',
    color: 'yellow',
    hint: 'Danger signs that cannot wait: high fever, severe pain, small or sick baby, pregnant with bleeding',
    rank: 1,
  },
  { code: 'R', label: 'Non-urgent', color: 'green', hint: 'Stable: waits in turn', rank: 2 },
];

/**
 * The visit's triage priority, if the nurse has set one.
 * @param encounter - The visit.
 * @returns The priority, or undefined.
 */
export function getTriagePriority(encounter: Encounter): TriagePriority | undefined {
  const code = encounter.priority?.coding?.find((c) => c.system === ActPrioritySystem)?.code;
  return TriagePriorities.find((p) => p.code === code);
}

export interface TriageResult {
  readonly priority: TriagePriority['code'];
  /** Reason for the visit (chief complaint) in the patient's words. */
  readonly reason?: string;
}

/**
 * Finishes triage: saves the priority and reason for the visit, then sends a patient who is waiting
 * for triage to the clinician's waiting list.
 * @param medplum - The Medplum client.
 * @param encounter - The visit (waiting for triage).
 * @param result - The nurse's triage.
 * @param now - The time (defaults to now).
 * @returns The updated Encounter.
 */
export async function triageVisit(
  medplum: MedplumClient,
  encounter: WithId<Encounter>,
  result: TriageResult,
  now = new Date()
): Promise<WithId<Encounter>> {
  const priority = TriagePriorities.find((p) => p.code === result.priority);
  if (!priority) {
    throw new Error('Choose a triage priority');
  }
  const reason = result.reason?.trim();
  const triaged: WithId<Encounter> = {
    ...encounter,
    priority: {
      coding: [{ system: ActPrioritySystem, code: priority.code, display: priority.label }],
      text: priority.label,
    },
    ...(reason ? { reasonCode: [{ text: reason }] } : {}),
  };
  // A visit already past triage keeps its place; only the priority and reason change
  return encounter.status === 'arrived'
    ? moveVisit(medplum, triaged, 'triaged', now)
    : medplum.updateResource<Encounter>(triaged);
}

/**
 * Board order: emergency first, then priority, then everyone else; longest wait first within each.
 * Visits not yet triaged sort with the non-urgent ones.
 * @param a - A visit.
 * @param b - Another visit.
 * @returns The sort order.
 */
export function compareVisitsForQueue(a: Encounter, b: Encounter): number {
  const rank = (e: Encounter): number => getTriagePriority(e)?.rank ?? 2;
  const since = (e: Encounter): string =>
    [...(e.statusHistory ?? [])].reverse().find((h) => h.status === e.status)?.period.start ?? e.period?.start ?? '';
  return rank(a) - rank(b) || since(a).localeCompare(since(b));
}

export interface TodaysVisits {
  readonly encounters: WithId<Encounter>[];
  /** Patients by reference ("Patient/id"). */
  readonly patients: Map<string, Patient>;
}

/**
 * Loads today's open visits with their patients (reading any patient the server did not include).
 * @param medplum - The Medplum client.
 * @param now - Today.
 * @returns The visits and patients.
 */
export async function loadTodaysVisits(medplum: MedplumClient, now = new Date()): Promise<TodaysVisits> {
  const bundle: Bundle = await medplum.search(
    'Encounter',
    { status: OpenVisitStatuses.join(','), _include: 'Encounter:subject', _count: '200' },
    { cache: 'no-cache' }
  );
  const patients = new Map<string, Patient>();
  const encounters: WithId<Encounter>[] = [];
  for (const entry of bundle.entry ?? []) {
    const r = entry.resource;
    if (r?.resourceType === 'Patient' && r.id) {
      patients.set(`Patient/${r.id}`, r);
    } else if (r?.resourceType === 'Encounter' && isOnTodaysBoard(r, now)) {
      encounters.push(r as WithId<Encounter>);
    }
  }
  const missing = [
    ...new Set(
      encounters
        .map((e) => e.subject?.reference)
        .filter((ref): ref is string => !!ref?.startsWith('Patient/') && !patients.has(ref))
    ),
  ];
  if (missing.length > 0) {
    const found = await medplum.searchResources('Patient', {
      _id: missing.map((r) => r.slice('Patient/'.length)).join(','),
      _count: '200',
    });
    found.forEach((p) => patients.set(`Patient/${p.id}`, p));
  }
  return { encounters, patients };
}
