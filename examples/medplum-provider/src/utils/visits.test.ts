// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import type { Encounter, Patient } from '@medplum/fhirtypes';
import { MockClient } from '@medplum/mock';
import { describe, expect, test } from 'vitest';
import type { VisitStage } from './visits';
import { canTakeNextStep, checkInPatient, formatWaitingTime, getVisitStage, isOnTodaysBoard, moveVisit } from './visits';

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
});
