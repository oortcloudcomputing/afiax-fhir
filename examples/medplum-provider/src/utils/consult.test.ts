// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import type { Patient } from '@medplum/fhirtypes';
import { MockClient } from '@medplum/mock';
import { describe, expect, test } from 'vitest';
import { addPhrase, findConsultRecord, formatConsultNote, parseConsultNote, saveConsultNote } from './consult';
import { checkInPatient, moveVisit } from './visits';

describe('Kenya consultation note', () => {
  test('format and parse round trip, leaving out empty sections', () => {
    const note = { history: 'Fever 3 days.\nNo cough.', examination: '', plan: 'Review in 1 week.' };
    const text = formatConsultNote(note);
    expect(text).toBe('History:\nFever 3 days.\nNo cough.\n\nPlan:\nReview in 1 week.');
    expect(parseConsultNote(text)).toEqual(note);
  });

  test('a note without headings goes into History', () => {
    expect(parseConsultNote('Seen and examined.')).toEqual({
      history: 'Seen and examined.',
      examination: '',
      plan: '',
    });
    expect(parseConsultNote(undefined)).toEqual({ history: '', examination: '', plan: '' });
  });

  test('phrases go on a new line', () => {
    expect(addPhrase('', 'Chest clear.')).toBe('Chest clear.');
    expect(addPhrase('Alert.  \n', 'Chest clear.')).toBe('Alert.\nChest clear.');
  });

  test('saves on the visit record and completes it', async () => {
    const medplum = new MockClient();
    const patient = await medplum.createResource<Patient>({ resourceType: 'Patient', name: [{ given: ['Amina'] }] });
    let visit = await checkInPatient(medplum, patient);
    visit = await moveVisit(medplum, visit, 'triaged');

    // No record yet: saving creates one
    const created = await saveConsultNote(medplum, visit, { history: 'Fever', examination: '', plan: '' });
    expect(created.status).toBe('in-progress');
    expect(created.note?.[0].text).toBe('History:\nFever');

    // Starting the consultation keeps the same record
    visit = await moveVisit(medplum, visit, 'in-progress');
    const updated = await saveConsultNote(
      medplum,
      visit,
      { history: 'Fever', examination: 'Chest clear', plan: '' },
      { complete: true }
    );
    expect(updated.id).toBe(created.id);
    expect(updated.status).toBe('completed');
    expect(parseConsultNote((await findConsultRecord(medplum, visit))?.note?.[0].text).examination).toBe('Chest clear');
  });
});
