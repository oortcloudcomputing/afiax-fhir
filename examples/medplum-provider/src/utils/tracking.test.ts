// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import type { WithId } from '@medplum/core';
import { KenyaDepartmentSystem } from '@medplum/core';
import type { Encounter, Patient, Task } from '@medplum/fhirtypes';
import { MockClient } from '@medplum/mock';
import { describe, expect, test } from 'vitest';
import {
  buildTrackingRows,
  formatMinutes,
  getWaitLevel,
  loadTrackingRows,
  patientInitials,
  summariseOrders,
  summariseStages,
} from './tracking';
import { ActPrioritySystem, VisitStages } from './visits';

const now = new Date('2026-11-30T10:00:00.000Z');

function visit(id: string, status: Encounter['status'], since: string, priority?: string): WithId<Encounter> {
  return {
    resourceType: 'Encounter',
    id,
    status,
    class: { code: 'AMB' },
    subject: { reference: 'Patient/p1' },
    period: { start: '2026-11-30T08:00:00.000Z' },
    statusHistory: [
      { status: 'arrived', period: { start: '2026-11-30T08:00:00.000Z', end: since } },
      { status, period: { start: since } },
    ],
    priority: priority ? { coding: [{ system: ActPrioritySystem, code: priority }] } : undefined,
    participant:
      status === 'in-progress' ? [{ individual: { reference: 'Practitioner/x', display: 'Dr Kamau' } }] : undefined,
  };
}

const order = (encounter: string, department: string, status: Task['status']): Task => ({
  resourceType: 'Task',
  status,
  intent: 'order',
  encounter: { reference: `Encounter/${encounter}` },
  performerType: [{ coding: [{ system: KenyaDepartmentSystem, code: department }] }],
});

describe('tracking board', () => {
  test('waits turn amber past target and red past twice the target', () => {
    expect(getWaitLevel('arrived', 10)).toBe('ok');
    expect(getWaitLevel('arrived', 20)).toBe('warn');
    expect(getWaitLevel('arrived', 31)).toBe('over');
    expect(getWaitLevel('planned', 500)).toBe('ok');
    expect(formatMinutes(8)).toBe('8m');
    expect(formatMinutes(65)).toBe('1h05');
  });

  test('wall display shows initials only', () => {
    const p: Patient = { resourceType: 'Patient', name: [{ given: ['Akinyi', 'Grace'], family: 'Odhiambo' }] };
    expect(patientInitials(p)).toBe('A. O.');
    expect(patientInitials(undefined)).toBe('—');
  });

  test('orders are summarised by department', () => {
    const orders = summariseOrders([
      order('v', 'laboratory', 'completed'),
      order('v', 'laboratory', 'in-progress'),
      order('v', 'pharmacy', 'requested'),
      order('v', 'radiology', 'cancelled'),
    ]);
    expect(orders).toEqual([
      { code: 'pharmacy', label: 'Pharmacy', total: 1, done: 0, started: 0 },
      { code: 'laboratory', label: 'Laboratory', total: 2, done: 1, started: 1 },
    ]);
  });

  test('rows put emergencies first, with time at stage, total time and clinician', () => {
    const rows = buildTrackingRows({
      encounters: [
        visit('a', 'triaged', '2026-11-30T09:20:00.000Z'),
        visit('b', 'in-progress', '2026-11-30T09:50:00.000Z', 'EM'),
      ],
      patients: new Map(),
      tasks: [order('b', 'laboratory', 'requested')],
      now,
    });
    expect(rows.map((r) => [r.encounter.id, r.stageMinutes, r.totalMinutes, r.level, r.clinician])).toEqual([
      ['b', 10, 120, 'ok', 'Dr Kamau'],
      ['a', 40, 120, 'warn', undefined],
    ]);
    expect(rows[0].orders[0].label).toBe('Laboratory');
    const summary = summariseStages(rows, VisitStages.slice(1));
    expect(summary.map((s) => [s.stage.status, s.count, s.longestMinutes, s.over])).toEqual([
      ['arrived', 0, 0, 0],
      ['triaged', 1, 40, 1],
      ['in-progress', 1, 10, 0],
    ]);
  });

  test('loads open visits with their order tasks', async () => {
    const medplum = new MockClient();
    const patient = await medplum.createResource<Patient>({
      resourceType: 'Patient',
      name: [{ given: ['Neema'], family: 'Wafula' }],
    });
    const encounter = await medplum.createResource<Encounter>({
      resourceType: 'Encounter',
      status: 'arrived',
      class: { code: 'AMB' },
      subject: { reference: `Patient/${patient.id}` },
      period: { start: new Date().toISOString() },
    });
    await medplum.createResource<Task>({
      ...order(encounter.id, 'laboratory', 'requested'),
      code: { coding: [{ system: 'http://hl7.org/fhir/CodeSystem/task-code', code: 'fulfill' }] },
    });
    const rows = (await loadTrackingRows(medplum)).filter((r) => r.encounter.id === encounter.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].patient?.id).toBe(patient.id);
    expect(rows[0].orders).toEqual([{ code: 'laboratory', label: 'Laboratory', total: 1, done: 0, started: 0 }]);
  });
});
