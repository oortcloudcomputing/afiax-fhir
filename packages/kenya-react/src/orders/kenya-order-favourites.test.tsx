// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { createReference, KenyaHealthProductSystem } from '@medplum/core';
import type { Basic, Encounter, Patient, ValueSet } from '@medplum/fhirtypes';
import { MockClient } from '@medplum/mock';
import { act, fireEvent, renderWithMedplum, screen, waitFor } from '../test-utils/render';
import type { KenyaOrderFavourite } from './kenya-order-favourites';
import {
  addKenyaOrderFavourite,
  formatKenyaOrderFavourite,
  KenyaMaxOrderFavourites,
  KenyaOrderFavouritesCode,
  KenyaOrderFavouritesExtension,
  KenyaUserPreferenceSystem,
  parseKenyaOrderFavourites,
  readKenyaOrderFavourites,
  removeKenyaOrderFavourite,
} from './kenya-order-favourites';
import { KenyaOrderEntry } from './KenyaOrderEntry';

const amoxicillin = { system: KenyaHealthProductSystem, code: 'GE10160', display: 'Amoxicillin 500 mg Oral Capsule' };
const amoxFavourite: KenyaOrderFavourite = {
  category: 'medication',
  code: amoxicillin,
  priority: 'routine',
  doseValue: 500,
  doseUnit: 'mg',
  frequency: 'TDS',
  route: 'RT10025',
  durationDays: 5,
  quantity: 15,
};

describe('order favourites helpers', () => {
  test('add puts the newest first, replaces an identical one, and caps the list', () => {
    let list = addKenyaOrderFavourite([], amoxFavourite);
    list = addKenyaOrderFavourite(list, { ...amoxFavourite, note: 'changed' });
    expect(list).toHaveLength(1);
    expect(list[0].note).toBe('changed');
    for (let i = 0; i < KenyaMaxOrderFavourites + 5; i++) {
      list = addKenyaOrderFavourite(list, { ...amoxFavourite, doseValue: i });
    }
    expect(list).toHaveLength(KenyaMaxOrderFavourites);
    expect(removeKenyaOrderFavourite(list, list[0])).toHaveLength(KenyaMaxOrderFavourites - 1);
  });

  test('label and parsing', () => {
    expect(formatKenyaOrderFavourite(amoxFavourite)).toBe('Amoxicillin 500 mg Oral Capsule 500 mg TDS 5 d');
    expect(parseKenyaOrderFavourites(undefined)).toEqual([]);
    expect(
      parseKenyaOrderFavourites({
        resourceType: 'Basic',
        code: {},
        extension: [{ url: KenyaOrderFavouritesExtension, valueString: 'not json' }],
      })
    ).toEqual([]);
  });
});

describe('KenyaOrderEntry favourites', () => {
  async function setup(withFavourite: boolean): Promise<{ medplum: MockClient; encounter: Encounter }> {
    const medplum = new MockClient();
    const patient = await medplum.createResource<Patient>({ resourceType: 'Patient', name: [{ family: 'Otieno' }] });
    const encounter = await medplum.createResource<Encounter>({
      resourceType: 'Encounter',
      status: 'in-progress',
      class: { code: 'AMB' },
      subject: createReference(patient),
    });
    if (withFavourite) {
      await medplum.createResource<Basic>({
        resourceType: 'Basic',
        code: { coding: [{ system: KenyaUserPreferenceSystem, code: KenyaOrderFavouritesCode }] },
        author: createReference(
          medplum.getProfile() as NonNullable<ReturnType<MockClient['getProfile']>>
        ) as Basic['author'],
        extension: [{ url: KenyaOrderFavouritesExtension, valueString: JSON.stringify([amoxFavourite]) }],
      });
    }
    const realGet = medplum.get.bind(medplum);
    jest
      .spyOn(medplum, 'get')
      .mockImplementation(((url: string | URL, options?: RequestInit) =>
        url.toString().includes('$knhts-search')
          ? Promise.resolve({ resourceType: 'ValueSet', expansion: { contains: [amoxicillin] } } as ValueSet)
          : realGet(url, options)) as typeof medplum.get);
    const realPost = medplum.post.bind(medplum);
    jest
      .spyOn(medplum, 'post')
      .mockImplementation(((url: string | URL, body: unknown) =>
        url.toString().includes('$cds-check')
          ? Promise.resolve({ resourceType: 'Parameters' })
          : realPost(url, body)) as typeof medplum.post);
    return { medplum, encounter };
  }

  test('tapping a favourite fills the form without placing it', async () => {
    const { medplum, encounter } = await setup(true);
    await act(async () => {
      renderWithMedplum(medplum, <KenyaOrderEntry encounter={encounter} />);
    });
    const chip = await screen.findByRole('button', { name: 'Amoxicillin 500 mg Oral Capsule 500 mg TDS 5 d' });
    await act(async () => {
      fireEvent.click(chip);
    });
    expect(screen.getByRole('combobox', { name: /Frequency/ })).toHaveValue('TDS');
    expect(screen.getByRole('combobox', { name: /Route/ })).toHaveValue('RT10025');
    expect(screen.getByRole('textbox', { name: /Quantity to dispense/ })).toHaveValue('15');
    expect(screen.getByRole('button', { name: 'In favourites' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Place order' })).toBeEnabled();
  });

  test('Save as favourite stores the order for this user', async () => {
    const { medplum, encounter } = await setup(false);
    await act(async () => {
      renderWithMedplum(medplum, <KenyaOrderEntry encounter={encounter} />);
    });
    expect(screen.queryByTestId('kenya-order-favourites')).not.toBeInTheDocument();
    await act(async () => {
      fireEvent.change(screen.getByRole('textbox', { name: /Medicine \(KNHTS HPT registry\)/ }), {
        target: { value: 'amox' },
      });
    });
    fireEvent.click(await screen.findByText('Amoxicillin 500 mg Oral Capsule (GE10160)', {}, { timeout: 3000 }));
    await act(async () => {
      fireEvent.change(screen.getByRole('textbox', { name: /^Dose/ }), { target: { value: '500' } });
      fireEvent.change(screen.getByRole('combobox', { name: /Frequency/ }), { target: { value: 'TDS' } });
      fireEvent.change(screen.getByRole('textbox', { name: /Duration/ }), { target: { value: '5' } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save as favourite' }));
    });
    await waitFor(() => expect(screen.getByTestId('kenya-order-favourites')).toBeInTheDocument());
    const saved = parseKenyaOrderFavourites(await readKenyaOrderFavourites(medplum));
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ category: 'medication', doseValue: 500, frequency: 'TDS', durationDays: 5 });
  });
});
