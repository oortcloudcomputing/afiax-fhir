// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
//
// The Kenya patient list: one row per patient with photo, identifiers, where they are in today's
// visit, safety alerts (allergies, unresolved serious alerts, not DHA verified) and what is new for
// the signed-in user about them (unread messages, results not yet reviewed). Each extra column is
// read only when the role may read it, so front desk and cashier get the list without clinical data.

import type { MedplumClient, WithId } from '@medplum/core';
import type { AllergyIntolerance, DetectedIssue, Encounter, Patient } from '@medplum/fhirtypes';
import { isKenyaUnverifiedPatient } from '@medplum/kenya-react';
import { canSearch } from './clinicalAccess';
import { loadInbox } from './inbox';
import { allergyName, isActiveAllergy } from './kenyaChart';
import { compareVisitsForQueue, isOnTodaysBoard, OpenVisitStatuses } from './visits';

export interface PatientListRow {
  readonly patient: WithId<Patient>;
  /** Today's open visit, if the patient is in the facility. */
  readonly visit?: WithId<Encounter>;
  readonly allergies: string[];
  /** Unresolved high-severity clinical alerts. */
  readonly alerts: string[];
  readonly unverified: boolean;
  /** New for me: unread messages and results not reviewed. */
  readonly newMessages: number;
  readonly newResults: number;
}

export interface PatientListQuery {
  /** Name, ID number or phone. */
  readonly text?: string;
  /** Only patients with an open visit today. */
  readonly inFacility?: boolean;
  readonly count?: number;
  readonly offset?: number;
}

const Chunk = 40;

async function byPatients<T extends Encounter | AllergyIntolerance | DetectedIssue>(
  medplum: MedplumClient,
  resourceType: T['resourceType'],
  param: string,
  refs: string[],
  extra: Record<string, string> = {}
): Promise<WithId<T>[]> {
  if (!canSearch(medplum, resourceType) || refs.length === 0) {
    return [];
  }
  const out: WithId<T>[] = [];
  for (let i = 0; i < refs.length; i += Chunk) {
    const found = await medplum
      .searchResources(
        resourceType,
        { [param]: refs.slice(i, i + Chunk).join(','), _count: '1000', ...extra },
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
 * The search for a typed text: digits search identifiers and phone, words search names.
 * @param text - What was typed.
 * @returns Search parameters for Patient.
 */
export function patientSearchParams(text: string | undefined): Record<string, string> {
  const t = text?.trim();
  if (!t) {
    return {};
  }
  if (/^\+?\d[\d\s-]{3,}$/.test(t)) {
    const digits = t.replace(/[\s-]/g, '');
    return digits.length >= 9 && /^(\+?254|0)7|^(\+?254|0)1/.test(digits) ? { phone: digits } : { identifier: digits };
  }
  if (/^EMG-/i.test(t)) {
    return { identifier: t.toUpperCase() };
  }
  return { name: t };
}

/**
 * Loads a page of the patient list.
 * @param medplum - The client.
 * @param query - Search text, today's visits only, paging.
 * @returns The rows and whether there are more.
 */
export async function loadPatientList(
  medplum: MedplumClient,
  query: PatientListQuery = {}
): Promise<{ rows: PatientListRow[]; more: boolean }> {
  const count = query.count ?? 25;
  let patients: WithId<Patient>[];
  let visits: WithId<Encounter>[] = [];
  let more = false;
  if (query.inFacility) {
    const bundle = await medplum.search(
      'Encounter',
      { status: OpenVisitStatuses.join(','), _include: 'Encounter:subject', _count: '200' },
      { cache: 'no-cache' }
    );
    visits = (bundle.entry ?? [])
      .map((e) => e.resource)
      .filter((r): r is WithId<Encounter> => r?.resourceType === 'Encounter' && isOnTodaysBoard(r));
    const ids = [...new Set(visits.map((v) => v.subject?.reference?.replace('Patient/', '')).filter(Boolean))];
    patients =
      ids.length > 0
        ? await medplum.searchResources('Patient', {
            _id: ids.join(','),
            _count: '200',
            ...patientSearchParams(query.text),
          })
        : [];
  } else {
    const bundle = await medplum.search(
      'Patient',
      {
        _count: String(count + 1),
        _offset: String(query.offset ?? 0),
        _sort: '-_lastUpdated',
        ...patientSearchParams(query.text),
      },
      { cache: 'no-cache' }
    );
    patients = (bundle.entry ?? []).map((e) => e.resource as WithId<Patient>);
    more = patients.length > count;
    patients = patients.slice(0, count);
  }

  const refs = patients.map((p) => `Patient/${p.id}`);
  const [open, allergies, issues, inbox] = await Promise.all([
    query.inFacility
      ? Promise.resolve(visits)
      : byPatients<Encounter>(medplum, 'Encounter', 'subject', refs, { status: OpenVisitStatuses.join(',') }),
    byPatients<AllergyIntolerance>(medplum, 'AllergyIntolerance', 'patient', refs),
    byPatients<DetectedIssue>(medplum, 'DetectedIssue', 'patient', refs, { _sort: '-identified' }),
    loadInbox(medplum).catch(() => undefined),
  ]);

  const rows = patients.map((patient) => {
    const ref = `Patient/${patient.id}`;
    return {
      patient,
      visit: open.find((v) => v.subject?.reference === ref && isOnTodaysBoard(v)),
      allergies: allergies.filter((a) => a.patient?.reference === ref && isActiveAllergy(a)).map(allergyName),
      alerts: issues
        .filter((i) => i.patient?.reference === ref && i.severity === 'high' && !i.mitigation?.length)
        .map((i) => i.detail ?? i.code?.text ?? 'Clinical alert'),
      unverified: isKenyaUnverifiedPatient(patient),
      newMessages: inbox?.messages.filter((m) => m.patient?.id === patient.id).length ?? 0,
      newResults: inbox?.results.filter((r) => r.patient?.id === patient.id).length ?? 0,
    };
  });
  // In the facility: emergencies and the longest wait first
  if (query.inFacility) {
    rows.sort((a, b) => (a.visit && b.visit ? compareVisitsForQueue(a.visit, b.visit) : 0));
  }
  return { rows, more };
}
