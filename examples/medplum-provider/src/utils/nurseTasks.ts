// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
//
// The nurse task list (UX phase 3, after Oracle Health's nurse task list and Epic's Brain): one list
// of what every patient in the building needs from nursing, each with a due time, overdue first.
//   Triage         a checked-in patient waiting for triage (due 15 min after arrival)
//   Repeat vitals  an emergency or priority patient (every 30 or 60 min after the last set)
//   Give medicine  a dose prescribed for giving in the clinic (stat, injection, IV) not yet recorded
//   Request        a clinician's request to nursing in the visit (a Task for the nurse)
// Everything is computed from the record; nothing is stored except what the nurse records.

import type { MedplumClient, WithId } from '@medplum/core';
import { getReferenceString } from '@medplum/core';
import type {
  Bundle,
  Encounter,
  MedicationAdministration,
  MedicationRequest,
  Observation,
  Patient,
  Reference,
  Task,
} from '@medplum/fhirtypes';
import { buildKenyaMedicationAdministration } from '@medplum/kenya-react';
import { getTriagePriority, isOnTodaysBoard, OpenVisitStatuses } from './visits';

/** Task.performerType for a request to nursing. */
export const NurseRequestPerformer = {
  system: 'https://afiax.africa/CodeSystem/kenya-department',
  code: 'nursing',
  display: 'Nursing',
};

/** Minutes from check-in to triage (Kenya outpatient triage target). */
export const TriageDueMinutes = 15;
/** Minutes between sets of vitals while an emergency or priority patient is in the building. */
export const RepeatVitalsMinutes: Record<string, number> = { EM: 30, UR: 60 };

export type NurseTaskKind = 'triage' | 'vitals' | 'medicine' | 'request';

export interface NurseTask {
  /** Stable key for lists. */
  readonly key: string;
  readonly kind: NurseTaskKind;
  readonly title: string;
  readonly detail?: string;
  readonly due: string;
  readonly encounter: WithId<Encounter>;
  readonly patient?: Patient;
  readonly request?: WithId<MedicationRequest>;
  readonly task?: WithId<Task>;
}

const VitalsCategory = 'vital-signs';

/**
 * Whether a prescription is given by the nurse in the clinic, rather than taken home: a stat or
 * "now" dose, an injection or a drip, or an order marked for in-facility use.
 * @param request - The prescription.
 * @returns True when the nurse gives it.
 */
export function isGivenInClinic(request: MedicationRequest): boolean {
  if (request.category?.some((c) => c.coding?.some((x) => x.code === 'inpatient'))) {
    return true;
  }
  const dosage = request.dosageInstruction?.[0];
  const text = [
    dosage?.text,
    dosage?.route?.text,
    dosage?.route?.coding?.[0]?.display,
    dosage?.route?.coding?.[0]?.code,
  ]
    .filter(Boolean)
    .join(' ');
  return /\b(stat|now|im|iv|sc|intramuscular|intravenous|subcutaneous|injection|infusion|nebuli[sz]e)\b/i.test(text);
}

function minutesAfter(iso: string, minutes: number): string {
  return new Date(new Date(iso).getTime() + minutes * 60000).toISOString();
}

function statusSince(encounter: Encounter): string | undefined {
  return (
    [...(encounter.statusHistory ?? [])].reverse().find((h) => h.status === encounter.status)?.period.start ??
    encounter.period?.start
  );
}

export interface NurseTaskInput {
  readonly encounters: WithId<Encounter>[];
  readonly patients: Map<string, Patient>;
  readonly requests: WithId<MedicationRequest>[];
  readonly administrations: MedicationAdministration[];
  readonly vitals: Observation[];
  readonly tasks: WithId<Task>[];
}

/**
 * Builds the task list from today's open visits and what has been recorded in them.
 * @param input - The visits, their patients, prescriptions, doses, vital signs and nursing Tasks.
 * @returns The tasks, overdue first, then by due time (emergencies first at the same time).
 */
export function buildNurseTasks(input: NurseTaskInput): NurseTask[] {
  const out: NurseTask[] = [];
  for (const encounter of input.encounters) {
    const ref = `Encounter/${encounter.id}`;
    const patient = encounter.subject?.reference ? input.patients.get(encounter.subject.reference) : undefined;
    const base = { encounter, patient };
    const since = statusSince(encounter) ?? encounter.meta?.lastUpdated ?? new Date().toISOString();
    const priority = getTriagePriority(encounter);

    if (encounter.status === 'arrived') {
      out.push({
        ...base,
        key: `triage-${encounter.id}`,
        kind: 'triage',
        title: 'Triage',
        detail: encounter.reasonCode?.[0]?.text,
        due: minutesAfter(since, priority?.code === 'EM' ? 0 : TriageDueMinutes),
      });
    }

    const interval = priority ? RepeatVitalsMinutes[priority.code] : undefined;
    if (interval && (encounter.status === 'triaged' || encounter.status === 'in-progress')) {
      const last = input.vitals
        .filter((o) => o.encounter?.reference === ref)
        .map((o) => o.effectiveDateTime ?? o.issued ?? o.meta?.lastUpdated ?? '')
        .sort()
        .pop();
      out.push({
        ...base,
        key: `vitals-${encounter.id}`,
        kind: 'vitals',
        title: 'Repeat vitals',
        detail: `${priority?.label}: every ${interval} min`,
        due: minutesAfter(last || since, interval),
      });
    }

    for (const request of input.requests) {
      if (request.encounter?.reference !== ref || request.status !== 'active' || !isGivenInClinic(request)) {
        continue;
      }
      const recorded = input.administrations.some((a) => a.request?.reference === `MedicationRequest/${request.id}`);
      if (!recorded) {
        out.push({
          ...base,
          key: `medicine-${request.id}`,
          kind: 'medicine',
          title: `Give ${request.medicationCodeableConcept?.text ?? request.medicationCodeableConcept?.coding?.[0]?.display ?? 'medicine'}`,
          detail: request.dosageInstruction?.[0]?.text,
          due: request.authoredOn ?? since,
          request,
        });
      }
    }

    for (const task of input.tasks) {
      if (task.encounter?.reference === ref) {
        out.push({
          ...base,
          key: `request-${task.id}`,
          kind: 'request',
          title: task.description ?? 'Nursing request',
          detail: task.requester?.display ? `From ${task.requester.display}` : undefined,
          due: task.restriction?.period?.end ?? task.authoredOn ?? since,
          task,
        });
      }
    }
  }
  const rank = (t: NurseTask): number => getTriagePriority(t.encounter)?.rank ?? 2;
  return out.sort((a, b) => a.due.localeCompare(b.due) || rank(a) - rank(b));
}

/**
 * How a task stands against the clock, e.g. "Overdue 12 min" or "Due in 20 min".
 * @param task - The task.
 * @param now - The current time.
 * @returns The text and whether it is overdue.
 */
export function formatDue(task: NurseTask, now = new Date()): { text: string; overdue: boolean } {
  const minutes = Math.round((new Date(task.due).getTime() - now.getTime()) / 60000);
  const span = (m: number): string =>
    m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
  if (minutes <= 0) {
    return { text: minutes === 0 ? 'Due now' : `Overdue ${span(-minutes)}`, overdue: minutes < 0 };
  }
  return { text: `Due in ${span(minutes)}`, overdue: false };
}

/** How many references go in one comma-separated (OR) search value. */
const Chunk = 40;

async function searchChunked<T extends MedicationRequest | MedicationAdministration | Observation | Task>(
  medplum: MedplumClient,
  resourceType: T['resourceType'],
  param: string,
  values: string[],
  extra: Record<string, string> = {}
): Promise<WithId<T>[]> {
  const out: WithId<T>[] = [];
  for (let i = 0; i < values.length; i += Chunk) {
    const found = await medplum
      .searchResources(
        resourceType,
        { [param]: values.slice(i, i + Chunk).join(','), _count: '1000', ...extra },
        {
          cache: 'no-cache',
        }
      )
      .catch(() => []);
    out.push(...(found as unknown as WithId<T>[]));
  }
  return out;
}

/**
 * Loads the nurse task list for today's open visits.
 * @param medplum - The client.
 * @param now - Today (for tests).
 * @returns The tasks.
 */
export async function loadNurseTasks(medplum: MedplumClient, now = new Date()): Promise<NurseTask[]> {
  const bundle: Bundle = await medplum.search(
    'Encounter',
    { status: OpenVisitStatuses.join(','), _include: 'Encounter:subject', _count: '200' },
    { cache: 'no-cache' }
  );
  const patients = new Map<string, Patient>();
  const encounters: WithId<Encounter>[] = [];
  for (const entry of bundle.entry ?? []) {
    const r = entry.resource;
    if (r?.resourceType === 'Patient') {
      patients.set(getReferenceString(r as WithId<Patient>), r);
    } else if (r?.resourceType === 'Encounter' && isOnTodaysBoard(r, now)) {
      encounters.push(r as WithId<Encounter>);
    }
  }
  const refs = encounters.filter((e) => e.status !== 'planned').map((e) => `Encounter/${e.id}`);
  const [requests, administrations, vitals, tasks] = await Promise.all([
    searchChunked<MedicationRequest>(medplum, 'MedicationRequest', 'encounter', refs, { status: 'active' }),
    searchChunked<MedicationAdministration>(medplum, 'MedicationAdministration', 'context', refs),
    searchChunked<Observation>(medplum, 'Observation', 'encounter', refs, { category: VitalsCategory }),
    searchChunked<Task>(medplum, 'Task', 'encounter', refs, {
      status: 'requested,accepted,in-progress',
      performer: `${NurseRequestPerformer.system}|${NurseRequestPerformer.code}`,
    }),
  ]);
  return buildNurseTasks({ encounters, patients, requests, administrations, vitals, tasks });
}

function me(medplum: MedplumClient): Reference | undefined {
  const profile = medplum.getProfile();
  if (!profile) {
    return undefined;
  }
  const name = (profile as Patient).name?.[0];
  const display = [name?.given?.join(' '), name?.family].filter(Boolean).join(' ') || undefined;
  return { reference: getReferenceString(profile), display };
}

/**
 * A clinician's request to nursing in a visit: a Task for the nurse task list.
 * @param medplum - The client.
 * @param encounter - The visit.
 * @param text - What the nurse should do.
 * @returns The Task.
 */
export async function sendNurseRequest(
  medplum: MedplumClient,
  encounter: WithId<Encounter>,
  text: string
): Promise<WithId<Task>> {
  const description = text.trim();
  if (!description) {
    throw new Error('Write what the nurse should do');
  }
  return medplum.createResource<Task>({
    resourceType: 'Task',
    status: 'requested',
    intent: 'order',
    priority: 'routine',
    description,
    for: encounter.subject as Task['for'],
    encounter: { reference: `Encounter/${encounter.id}` },
    authoredOn: new Date().toISOString(),
    requester: me(medplum) as Task['requester'],
    performerType: [{ coding: [NurseRequestPerformer], text: NurseRequestPerformer.display }],
  });
}

/**
 * Marks a nursing request done, by the signed-in nurse.
 * @param medplum - The client.
 * @param task - The request.
 * @returns The updated Task.
 */
export function completeNurseRequest(medplum: MedplumClient, task: WithId<Task>): Promise<Task> {
  return medplum.updateResource<Task>({
    ...task,
    status: 'completed',
    owner: task.owner ?? (me(medplum) as Task['owner']),
    lastModified: new Date().toISOString(),
  });
}

/**
 * Records a dose given (or not given) from the task list.
 * @param medplum - The client.
 * @param task - The medicine task.
 * @param given - Whether the dose was given.
 * @param note - Why it was not given, or a note on the dose.
 * @returns The MedicationAdministration.
 */
export async function recordNurseDose(
  medplum: MedplumClient,
  task: NurseTask,
  given: boolean,
  note?: string
): Promise<MedicationAdministration> {
  if (!task.request) {
    throw new Error('This task has no prescription');
  }
  if (!given && !note?.trim()) {
    throw new Error('Say why the dose was not given');
  }
  return medplum.createResource(
    buildKenyaMedicationAdministration({
      request: task.request,
      encounter: task.encounter,
      given,
      note,
      performer: me(medplum),
    })
  );
}
