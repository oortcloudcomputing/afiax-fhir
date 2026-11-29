// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import type { WithId } from '@medplum/core';
import type { Encounter, Patient } from '@medplum/fhirtypes';
import { useMedplum } from '@medplum/react';
import { useCallback, useEffect, useState } from 'react';
import { checkInPatient, isOnTodaysBoard } from '../utils/visits';

export interface OpenVisit {
  /** The patient's visit in the facility today; null when none, undefined while loading. */
  readonly visit: WithId<Encounter> | null | undefined;
  readonly reload: () => Promise<void>;
  /** Checks the patient in and returns the new visit. */
  readonly checkIn: () => Promise<WithId<Encounter>>;
}

/**
 * The patient's open visit today (checked in, triaged or with a clinician).
 * @param patient - The patient.
 * @returns The visit, and functions to reload it or check the patient in.
 */
export function useOpenVisit(patient: Patient | undefined): OpenVisit {
  const medplum = useMedplum();
  const [visit, setVisit] = useState<WithId<Encounter> | null>();
  const patientId = patient?.id;

  const reload = useCallback(async (): Promise<void> => {
    if (!patientId) {
      return;
    }
    const visits = await medplum.searchResources(
      'Encounter',
      { subject: `Patient/${patientId}`, status: 'arrived,triaged,in-progress', _sort: '-date', _count: '10' },
      { cache: 'no-cache' }
    );
    setVisit(visits.find((v) => isOnTodaysBoard(v)) ?? null);
  }, [medplum, patientId]);

  useEffect(() => {
    reload().catch(() => setVisit(null));
  }, [reload]);

  const checkIn = useCallback(async (): Promise<WithId<Encounter>> => {
    if (!patient) {
      throw new Error('No patient');
    }
    const created = await checkInPatient(medplum, patient);
    setVisit(created);
    return created;
  }, [medplum, patient]);

  return { visit, reload, checkIn };
}
