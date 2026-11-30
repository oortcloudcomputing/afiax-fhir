// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import type { Encounter, Patient } from '@medplum/fhirtypes';
import { MockClient } from '@medplum/mock';
import { describe, expect, test } from 'vitest';
import type { VisitStage } from './visits';
import {
  canTakeNextStep,
  checkInPatient,
  compareVisitsForQueue,
  formatWaitingTime,
  getTriagePriority,
  getVisitStage,
  isOnTodaysBoard,
  moveVisit,
  triageVisit,
} from './visits';

const stage = (s: Encounter['status']): VisitStage => getVisitStage(s) as VisitStage;

describe('Kenya visit flow', () => {
  test('check in, triage, consult, finish', async () => {
    const medplum = new MockClient();
    const patient = await medplum.createResource<Patient>({ resourceType: 'Patient', name: [{ given: ['Amina'] }] });
    const t0 = new Date('2026-11-30T08:00:00Z');
    let visit = await checkInPatient(medplum, patient, t0);
    expect(visit.status).toBe('arrived');
    expect(visit.class.code).toBe('AMB');
    expect(visit.period?.start).toBe(t0.toISOString());

    visit = await moveVisit(medplum, visit, 'triaged', new Date('2026-11-30T08:20:00Z'));
    expect(visit.statusHistory?.[0].period.end).toBe('2026-11-30T08:20:00.000Z');
    expect(formatWaitingTime(visit, new Date('2026-11-30T09:25:00Z'))).toBe('1 h 05 min');

    visit = await moveVisit(medplum, visit, 'in-progress');
    const note = await medplum.searchOne('ClinicalImpression', { encounter: `Encounter/${visit.id}` });
    expect(note).toBeDefined();

    visit = await moveVisit(medplum, visit, 'finished');
    expect(visit.period?.end).toBeDefined();
    expect(visit.statusHistory).toHaveLength(4);
  });

  test('who may take each step', () => {
    expect(canTakeNextStep(stage('arrived'), 'front-desk')).toBe(false);
    expect(canTakeNextStep(stage('arrived'), 'nurse')).toBe(true);
    expect(canTakeNextStep(stage('triaged'), 'nurse')).toBe(false);
    expect(canTakeNextStep(stage('triaged'), undefined)).toBe(true);
  });

  test('booked visits show on the board only on their day', () => {
    const now = new Date('2026-11-30T10:00:00Z');
    const booked = (start: string): Encounter =>
      ({ resourceType: 'Encounter', status: 'planned', class: {}, period: { start } }) as Encounter;
    expect(isOnTodaysBoard(booked('2026-11-30T14:00:00Z'), now)).toBe(true);
    expect(isOnTodaysBoard(booked('2026-12-02T14:00:00Z'), now)).toBe(false);
    expect(isOnTodaysBoard({ resourceType: 'Encounter', status: 'arrived', class: {} }, now)).toBe(true);
  });

  test('triage saves priority and reason, then sends to the clinician', async () => {
    const medplum = new MockClient();
    const patient = await medplum.createResource<Patient>({ resourceType: 'Patient', name: [{ given: ['Baraka'] }] });
    const visit = await checkInPatient(medplum, patient, new Date('2026-11-30T08:00:00Z'));
    await expect(triageVisit(medplum, visit, { priority: 'X' as 'R' })).rejects.toThrow('Choose a triage priority');

    const triaged = await triageVisit(medplum, visit, { priority: 'UR', reason: '  Fever for 3 days ' });
    expect(triaged.status).toBe('triaged');
    expect(getTriagePriority(triaged)?.label).toBe('Priority');
    expect(triaged.reasonCode?.[0].text).toBe('Fever for 3 days');
  });

  test('queue order: emergency first, then longest wait', () => {
    const at = (start: string, code?: string): Encounter => ({
      resourceType: 'Encounter',
      status: 'triaged',
      class: { code: 'AMB' },
      statusHistory: [{ status: 'triaged', period: { start } }],
      ...(code ? { priority: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/v3-ActPriority', code }] } } : {}),
    });
    const late = at('2026-11-30T09:00:00Z', 'R');
    const early = at('2026-11-30T08:00:00Z');
    const emergency = at('2026-11-30T09:30:00Z', 'EM');
    const urgent = at('2026-11-30T09:10:00Z', 'UR');
    expect([late, early, urgent, emergency].sort(compareVisitsForQueue)).toEqual([emergency, urgent, early, late]);
  });
});

