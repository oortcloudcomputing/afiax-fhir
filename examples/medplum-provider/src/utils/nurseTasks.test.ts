// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import type { WithId } from '@medplum/core';
import type { Encounter, MedicationRequest, Patient } from '@medplum/fhirtypes';
import { MockClient } from '@medplum/mock';
import { describe, expect, test } from 'vitest';
import type { NurseTask } from './nurseTasks';
import {
  buildNurseTasks,
  formatDue,
  isGivenInClinic,
  loadNurseTasks,
  recordNurseDose,
  sendNurseRequest,
} from './nurseTasks';
import { ActPrioritySystem } from './visits';

const t0 = '2026-11-30T08:00:00.000Z';

function visit(id: string, status: Encounter['status'], priority?: 'EM' | 'UR' | 'R'): WithId<Encounter> {
  return {
    resourceType: 'Encounter',
    id,
    status,
    class: { code: 'AMB' },
    subject: { reference: 'Patient/p1' },
    period: { start: t0 },
    statusHistory: [{ status, period: { start: t0 } }],
    priority: priority ? { coding: [{ system: ActPrioritySystem, code: priority }] } : undefined,
  };
}

const empty = { patients: new Map<string, Patient>(), requests: [], administrations: [], vitals: [], tasks: [] };

describe('nurse task list', () => {
  test('triage is due 15 minutes after arrival, at once for an emergency', () => {
    const tasks = buildNurseTasks({ ...empty, encounters: [visit('a', 'arrived')] });
    expect(tasks.map((t) => [t.kind, t.due])).toEqual([['triage', '2026-11-30T08:15:00.000Z']]);
    expect(formatDue(tasks[0], new Date('2026-11-30T08:27:00Z'))).toEqual({ text: 'Overdue 12 min', overdue: true });
    expect(formatDue(tasks[0], new Date('2026-11-30T08:05:00Z'))).toEqual({ text: 'Due in 10 min', overdue: false });
  });

  test('emergency and priority patients get repeat vitals after the last set', () => {
    const tasks = buildNurseTasks({
      ...empty,
      encounters: [visit('em', 'triaged', 'EM'), visit('ur', 'in-progress', 'UR'), visit('r', 'triaged', 'R')],
      vitals: [
        {
          resourceType: 'Observation',
          status: 'final',
          code: {},
          encounter: { reference: 'Encounter/em' },
          effectiveDateTime: '2026-11-30T09:00:00.000Z',
        },
      ],
    });
    expect(tasks.map((t) => [t.key, t.due])).toEqual([
      ['vitals-ur', '2026-11-30T09:00:00.000Z'],
      ['vitals-em', '2026-11-30T09:30:00.000Z'],
    ]);
  });

  test('only doses for the clinic that are not yet recorded', () => {
    const rx = (id: string, text: string): WithId<MedicationRequest> => ({
      resourceType: 'MedicationRequest',
      id,
      status: 'active',
      intent: 'order',
      subject: { reference: 'Patient/p1' },
      encounter: { reference: 'Encounter/v' },
      medicationCodeableConcept: { text: id },
      dosageInstruction: [{ text }],
    });
    expect(isGivenInClinic(rx('a', 'Ceftriaxone 1 g IV stat'))).toBe(true);
    expect(isGivenInClinic(rx('b', '1 tablet three times a day for 5 days'))).toBe(false);
    const tasks = buildNurseTasks({
      ...empty,
      encounters: [visit('v', 'in-progress')],
      requests: [
        rx('Artesunate', '2.4 mg/kg IV now'),
        rx('Paracetamol', '1 g orally three times a day'),
        rx('Diclofenac', '75 mg IM stat'),
      ],
      administrations: [
        {
          resourceType: 'MedicationAdministration',
          status: 'completed',
          subject: {},
          effectiveDateTime: t0,
          request: { reference: 'MedicationRequest/Diclofenac' },
        },
      ],
    });
    expect(tasks.map((t) => t.title)).toEqual(['Give Artesunate']);
  });

  test('a clinician request reaches the list, and doses are recorded from it', async () => {
    const medplum = new MockClient();
    const patient = await medplum.createResource<Patient>({ resourceType: 'Patient', name: [{ given: ['Neema'] }] });
    const encounter = await medplum.createResource<Encounter>({
      resourceType: 'Encounter',
      status: 'in-progress',
      class: { code: 'AMB' },
      subject: { reference: `Patient/${patient.id}` },
      period: { start: new Date().toISOString() },
    });
    const request = await medplum.createResource<MedicationRequest>({
      resourceType: 'MedicationRequest',
      status: 'active',
      intent: 'order',
      subject: { reference: `Patient/${patient.id}` },
      encounter: { reference: `Encounter/${encounter.id}` },
      medicationCodeableConcept: { text: 'Gentamicin' },
      dosageInstruction: [{ text: '80 mg IM stat' }],
    });
    await sendNurseRequest(medplum, encounter, 'Dress the wound');
    await expect(sendNurseRequest(medplum, encounter, '  ')).rejects.toThrow('Write what the nurse should do');

    const tasks = await loadNurseTasks(medplum);
    const mine = tasks.filter((t) => t.encounter.id === encounter.id);
    expect(mine.map((t) => t.title).sort()).toEqual(['Dress the wound', 'Give Gentamicin']);

    const medicine = mine.find((t) => t.kind === 'medicine') as NurseTask;
    await expect(recordNurseDose(medplum, medicine, false)).rejects.toThrow('Say why the dose was not given');
    const given = await recordNurseDose(medplum, medicine, true);
    expect(given.status).toBe('completed');
    expect(given.request?.reference).toBe(`MedicationRequest/${request.id}`);
    const after = await loadNurseTasks(medplum);
    expect(after.filter((t) => t.encounter.id === encounter.id).map((t) => t.title)).toEqual(['Dress the wound']);
  });
});
