// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
//
// The staff inbox (after Epic's In Basket): one place for the results of my orders, messages sent to
// me, and tasks I own. Everything is read with the signed-in user's own access.

import type { MedplumClient, WithId } from '@medplum/core';
import { getReferenceString } from '@medplum/core';
import type { Annotation, Bundle, Communication, DiagnosticReport, Patient, Resource, Task } from '@medplum/fhirtypes';

/** Tag a clinician puts on a completed order's Task once they have seen the result. */
export const InboxTagSystem = 'https://afiax.africa/kenya/inbox';
export const InboxReviewedCode = 'reviewed';
/** Task.code of a department order (set by Encounter/$kenya-order). */
const FulfillCode = 'fulfill';
/** How far back the Results tab looks. */
export const InboxResultDays = 30;

export interface InboxResult {
  readonly task: WithId<Task>;
  readonly patient?: Patient;
  readonly reports: DiagnosticReport[];
}

export interface InboxMessage {
  readonly communication: WithId<Communication>;
  readonly patient?: Patient;
}

export interface InboxTask {
  readonly task: WithId<Task>;
  readonly patient?: Patient;
}

export interface Inbox {
  readonly results: InboxResult[];
  readonly messages: InboxMessage[];
  readonly tasks: InboxTask[];
}

/**
 * Whether the signed-in clinician has already marked this result as seen.
 * @param task - The order's Task.
 * @returns True when it carries the reviewed tag.
 */
export function isResultReviewed(task: Task): boolean {
  return !!task.meta?.tag?.some((t) => t.system === InboxTagSystem && t.code === InboxReviewedCode);
}

/**
 * Whether a Task is a department order (its result belongs in Results, not in My tasks).
 * @param task - The Task.
 * @returns True for a $kenya-order Task.
 */
export function isOrderTask(task: Task): boolean {
  return !!task.code?.coding?.some((c) => c.code === FulfillCode);
}

/**
 * Whether a completed order has a result to read: anything but a dispensed medicine.
 * @param task - The order's Task.
 * @returns True for laboratory, imaging and other department results.
 */
export function hasResult(task: Task): boolean {
  return isOrderTask(task) && !task.focus?.reference?.startsWith('MedicationRequest/');
}

/**
 * A role without access to one of the lists still gets the others.
 * @returns An empty search result.
 */
function emptyBundle(): Bundle {
  return { resourceType: 'Bundle', type: 'searchset', entry: [] };
}

function patientsIn(bundle: Bundle): Map<string, Patient> {
  const map = new Map<string, Patient>();
  for (const entry of bundle.entry ?? []) {
    const r = entry.resource;
    if (r?.resourceType === 'Patient' && r.id) {
      map.set(`Patient/${r.id}`, r);
    }
  }
  return map;
}

function matches<T extends Resource>(bundle: Bundle, resourceType: T['resourceType']): WithId<T>[] {
  return (bundle.entry ?? [])
    .filter((e) => e.search?.mode !== 'include' && e.resource?.resourceType === resourceType)
    .map((e) => e.resource as WithId<T>);
}

/**
 * Loads the signed-in user's inbox.
 * @param medplum - The client.
 * @param now - The current time (for tests).
 * @returns Unreviewed results of my orders, open messages to me and tasks I own, newest first.
 */
export async function loadInbox(medplum: MedplumClient, now = new Date()): Promise<Inbox> {
  const profile = medplum.getProfile();
  if (!profile) {
    return { results: [], messages: [], tasks: [] };
  }
  const me = getReferenceString(profile);
  const since = new Date(now.getTime() - InboxResultDays * 24 * 60 * 60 * 1000).toISOString();
  const [orderBundle, messageBundle, taskBundle] = await Promise.all([
    medplum
      .search(
        'Task',
        {
          requester: me,
          status: 'completed',
          _lastUpdated: `ge${since}`,
          _include: 'Task:patient',
          _sort: '-_lastUpdated',
          _count: '100',
        },
        { cache: 'no-cache' }
      )
      .catch(emptyBundle),
    medplum
      .search(
        'Communication',
        { recipient: me, status: 'in-progress', _include: 'Communication:subject', _sort: '-sent', _count: '100' },
        { cache: 'no-cache' }
      )
      .catch(emptyBundle),
    medplum
      .search(
        'Task',
        {
          owner: me,
          status: 'requested,accepted,in-progress',
          _include: 'Task:patient',
          _sort: '-_lastUpdated',
          _count: '100',
        },
        { cache: 'no-cache' }
      )
      .catch(emptyBundle),
  ]);

  const patients = new Map([...patientsIn(orderBundle), ...patientsIn(messageBundle), ...patientsIn(taskBundle)]);
  // Fetch any patient the server did not include
  const wanted = [
    ...matches<Task>(orderBundle, 'Task').map((t) => t.for?.reference),
    ...matches<Communication>(messageBundle, 'Communication').map((c) => c.subject?.reference),
    ...matches<Task>(taskBundle, 'Task').map((t) => t.for?.reference),
  ].filter((r): r is string => !!r?.startsWith('Patient/') && !patients.has(r));
  const missingIds = [...new Set(wanted)].map((r) => r.slice('Patient/'.length));
  if (missingIds.length > 0) {
    const found = await medplum.searchResources('Patient', { _id: missingIds.join(','), _count: '200' });
    found.forEach((p) => patients.set(`Patient/${p.id}`, p));
  }
  const patientOf = (ref: string | undefined): Patient | undefined => (ref ? patients.get(ref) : undefined);

  const orderTasks = matches<Task>(orderBundle, 'Task').filter((t) => hasResult(t) && !isResultReviewed(t));
  const focusRefs = orderTasks.map((t) => t.focus?.reference).filter((r): r is string => !!r);
  const reports =
    focusRefs.length > 0
      ? await medplum.searchResources(
          'DiagnosticReport',
          { 'based-on': focusRefs.join(','), _count: '200' },
          { cache: 'no-cache' }
        )
      : [];

  return {
    results: orderTasks.map((task) => ({
      task,
      patient: patientOf(task.for?.reference),
      reports: reports.filter((r) => r.basedOn?.some((b) => b.reference === task.focus?.reference)),
    })),
    messages: matches<Communication>(messageBundle, 'Communication').map((communication) => ({
      communication,
      patient: patientOf(communication.subject?.reference),
    })),
    tasks: matches<Task>(taskBundle, 'Task')
      .filter((t) => !isOrderTask(t))
      .map((task) => ({ task, patient: patientOf(task.for?.reference) })),
  };
}

/**
 * Marks a result as seen: tags the order's Task and notes who reviewed it and when.
 * @param medplum - The client.
 * @param task - The completed order's Task.
 * @returns The updated Task.
 */
export async function markResultReviewed(medplum: MedplumClient, task: WithId<Task>): Promise<Task> {
  const profile = medplum.getProfile();
  const now = new Date().toISOString();
  return medplum.updateResource<Task>({
    ...task,
    meta: {
      ...task.meta,
      tag: [...(task.meta?.tag ?? []), { system: InboxTagSystem, code: InboxReviewedCode, display: 'Result reviewed' }],
    },
    note: [
      ...(task.note ?? []),
      {
        text: 'Result reviewed',
        time: now,
        authorReference: profile
          ? ({ reference: getReferenceString(profile) } as Annotation['authorReference'])
          : undefined,
      },
    ],
  });
}

/**
 * Marks a message as read (completed), so it leaves the inbox.
 * @param medplum - The client.
 * @param communication - The message.
 * @returns The updated Communication.
 */
export async function markMessageRead(
  medplum: MedplumClient,
  communication: WithId<Communication>
): Promise<Communication> {
  return medplum.updateResource<Communication>({
    ...communication,
    status: 'completed',
    received: communication.received ?? new Date().toISOString(),
  });
}

/**
 * Marks one of my tasks as done.
 * @param medplum - The client.
 * @param task - The task.
 * @returns The updated Task.
 */
export async function completeInboxTask(medplum: MedplumClient, task: WithId<Task>): Promise<Task> {
  return medplum.updateResource<Task>({ ...task, status: 'completed', lastModified: new Date().toISOString() });
}

/**
 * A message's text: its first text payload.
 * @param communication - The message.
 * @returns The text, or a placeholder for a message with only attachments.
 */
export function getMessageText(communication: Communication): string {
  return communication.payload?.find((p) => p.contentString)?.contentString ?? '(attachment)';
}
