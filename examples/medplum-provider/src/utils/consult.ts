// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
//
// Kenya consultation (UX phase 2, consult workspace): the clinician's note for a visit. The note lives
// in the visit's ClinicalImpression as one readable text (note[0], as the upstream encounter chart
// reads it) with a heading per section, so it prints and reads well anywhere, and the panel splits it
// back into its sections.
import type { MedplumClient, WithId } from '@medplum/core';
import { createReference, getReferenceString } from '@medplum/core';
import type { ClinicalImpression, Encounter } from '@medplum/fhirtypes';

export type ConsultSectionKey = 'history' | 'examination' | 'plan';

export interface ConsultSection {
  readonly key: ConsultSectionKey;
  /** The heading written in the note. */
  readonly heading: string;
  readonly label: string;
  readonly description: string;
  /** Text shortcuts the clinician can add with one tap (SmartPhrase-style). */
  readonly phrases: readonly { readonly label: string; readonly text: string; readonly underFive?: boolean }[];
}

export const ConsultSections: readonly ConsultSection[] = [
  {
    key: 'history',
    heading: 'History',
    label: 'History',
    description: 'Presenting complaint and its history, relevant past history, medicines',
    phrases: [
      { label: 'No known chronic illness', text: 'No known chronic illness. Not on regular medicines.' },
      {
        label: 'No danger signs (child)',
        underFive: true,
        text: 'No general danger signs: able to drink or breastfeed, no vomiting everything, no convulsions, not lethargic.',
      },
    ],
  },
  {
    key: 'examination',
    heading: 'Examination',
    label: 'Examination',
    description: 'General condition and the systems examined',
    phrases: [
      {
        label: 'General: NAD',
        text: 'Alert, not in distress. No pallor, jaundice, cyanosis, lymphadenopathy or oedema.',
      },
      { label: 'Chest clear', text: 'Chest: clear, good air entry both sides, no added sounds.' },
      { label: 'Abdomen normal', text: 'Abdomen: soft, non-tender, no masses, no organomegaly.' },
    ],
  },
  {
    key: 'plan',
    heading: 'Plan',
    label: 'Plan and advice',
    description: 'What happens next: treatment, advice given, follow-up',
    phrases: [
      { label: 'Review if worse', text: 'Advised to come back at once if worse or not better in 2 days.' },
      { label: 'Review in 1 week', text: 'Review in 1 week.' },
    ],
  },
];

export type ConsultNote = Record<ConsultSectionKey, string>;

export const EmptyConsultNote: ConsultNote = { history: '', examination: '', plan: '' };

/**
 * Writes the sections as one note with a heading line per section ("History:"), leaving out empty ones.
 * @param note - The sections.
 * @returns The note text.
 */
export function formatConsultNote(note: ConsultNote): string {
  return ConsultSections.filter((s) => note[s.key].trim())
    .map((s) => `${s.heading}:\n${note[s.key].trim()}`)
    .join('\n\n');
}

/**
 * Splits a note back into its sections. Text before the first heading, or a note written elsewhere
 * without headings, goes into History so nothing is lost.
 * @param text - The note text.
 * @returns The sections.
 */
export function parseConsultNote(text: string | undefined): ConsultNote {
  const note: ConsultNote = { ...EmptyConsultNote };
  if (!text?.trim()) {
    return note;
  }
  let current: ConsultSectionKey = 'history';
  const lines: Record<ConsultSectionKey, string[]> = { history: [], examination: [], plan: [] };
  for (const line of text.split('\n')) {
    const section = ConsultSections.find((s) => line.trim().toLowerCase() === `${s.heading.toLowerCase()}:`);
    if (section) {
      current = section.key;
    } else {
      lines[current].push(line);
    }
  }
  for (const s of ConsultSections) {
    note[s.key] = lines[s.key].join('\n').trim();
  }
  return note;
}

/**
 * Adds a phrase to a section's text on a new line (or as the text, when empty).
 * @param text - The section's text.
 * @param phrase - The phrase.
 * @returns The new text.
 */
export function addPhrase(text: string, phrase: string): string {
  const trimmed = text.trimEnd();
  return trimmed ? `${trimmed}\n${phrase}` : phrase;
}

/**
 * The visit's consultation record (ClinicalImpression), if any.
 * @param medplum - The Medplum client.
 * @param encounter - The visit.
 * @returns The ClinicalImpression, or undefined.
 */
export async function findConsultRecord(
  medplum: MedplumClient,
  encounter: WithId<Encounter>
): Promise<WithId<ClinicalImpression> | undefined> {
  return medplum.searchOne(
    'ClinicalImpression',
    { encounter: getReferenceString(encounter), _sort: '-_lastUpdated' },
    { cache: 'no-cache' }
  );
}

/**
 * Saves the clinician's note on the visit's ClinicalImpression, creating it when the visit has none.
 * Finishing the consultation also completes the ClinicalImpression.
 * @param medplum - The Medplum client.
 * @param encounter - The visit.
 * @param note - The sections.
 * @param options - Options.
 * @param options.complete - Mark the consultation record completed (the visit is finishing).
 * @param options.existing - The record already loaded, to save a search.
 * @returns The saved ClinicalImpression.
 */
export async function saveConsultNote(
  medplum: MedplumClient,
  encounter: WithId<Encounter>,
  note: ConsultNote,
  options: { complete?: boolean; existing?: WithId<ClinicalImpression> } = {}
): Promise<WithId<ClinicalImpression>> {
  const existing = options.existing ?? (await findConsultRecord(medplum, encounter));
  const text = formatConsultNote(note);
  const status: ClinicalImpression['status'] = options.complete ? 'completed' : (existing?.status ?? 'in-progress');
  if (existing) {
    const { note: _old, ...rest } = existing;
    return medplum.updateResource<ClinicalImpression>({ ...rest, status, ...(text ? { note: [{ text }] } : {}) });
  }
  if (!encounter.subject) {
    throw new Error('The visit has no patient');
  }
  return medplum.createResource<ClinicalImpression>({
    resourceType: 'ClinicalImpression',
    status,
    description: 'Consultation',
    subject: encounter.subject,
    encounter: createReference(encounter),
    date: new Date().toISOString(),
    ...(text ? { note: [{ text }] } : {}),
  });
}
