// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { createReference, getReferenceString } from '@medplum/core';
import type { Communication, Patient, ServiceRequest, Task } from '@medplum/fhirtypes';
import { MockClient } from '@medplum/mock';
import { MedplumProvider } from '@medplum/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, test } from 'vitest';
import { act, fireEvent, render, screen } from '../../test-utils/render';
import { isResultReviewed } from '../../utils/inbox';
import { InboxPage } from './InboxPage';

async function seed(medplum: MockClient): Promise<{ order: Task }> {
  const me = { reference: getReferenceString(medplum.getProfile() as Patient) } as Task['requester'];
  const patient = await medplum.createResource<Patient>({
    resourceType: 'Patient',
    name: [{ given: ['Wanjiru'], family: 'Kamau' }],
  });
  const request = await medplum.createResource<ServiceRequest>({
    resourceType: 'ServiceRequest',
    status: 'completed',
    intent: 'order',
    subject: createReference(patient),
  });
  const fulfill = { coding: [{ system: 'http://hl7.org/fhir/CodeSystem/task-code', code: 'fulfill' }] };
  const order = await medplum.createResource<Task>({
    resourceType: 'Task',
    status: 'completed',
    intent: 'order',
    priority: 'urgent',
    code: fulfill,
    description: 'Laboratory: Full haemogram',
    focus: createReference(request),
    for: createReference(patient),
    requester: me,
    businessStatus: { text: 'Completed' },
  });
  // A dispensed medicine is not a result
  await medplum.createResource<Task>({
    resourceType: 'Task',
    status: 'completed',
    intent: 'order',
    code: fulfill,
    description: 'Medication: Amoxicillin',
    focus: { reference: 'MedicationRequest/abc' },
    for: createReference(patient),
    requester: me,
  });
  await medplum.createResource<Communication>({
    resourceType: 'Communication',
    status: 'in-progress',
    recipient: [me as NonNullable<Communication['recipient']>[number]],
    subject: createReference(patient),
    payload: [{ contentString: 'Please review the haemogram today' }],
  });
  await medplum.createResource<Task>({
    resourceType: 'Task',
    status: 'requested',
    intent: 'order',
    description: 'Call patient with results',
    owner: me as Task['owner'],
    for: createReference(patient),
  });
  return { order };
}

async function setup(medplum: MockClient): Promise<void> {
  await act(async () => {
    render(
      <MemoryRouter initialEntries={['/kenya/inbox']}>
        <MedplumProvider medplum={medplum}>
          <InboxPage />
        </MedplumProvider>
      </MemoryRouter>
    );
  });
}

describe('InboxPage', () => {
  test('shows my results, messages and tasks, and clears a reviewed result', async () => {
    const medplum = new MockClient();
    const { order } = await seed(medplum);
    await setup(medplum);

    expect(await screen.findByText('Laboratory: Full haemogram')).toBeInTheDocument();
    expect(screen.queryByText('Medication: Amoxicillin')).not.toBeInTheDocument();
    expect(screen.getByText('Urgent')).toBeInTheDocument();
    expect(screen.getAllByText('Wanjiru Kamau').length).toBeGreaterThan(0);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Mark reviewed' }));
    });
    expect(await screen.findByText(/No new results from your orders/)).toBeInTheDocument();
    expect(isResultReviewed(await medplum.readResource('Task', order.id as string))).toBe(true);

    await act(async () => {
      fireEvent.click(screen.getByRole('tab', { name: /Messages/ }));
    });
    expect(await screen.findByText('Please review the haemogram today')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('tab', { name: /Tasks/ }));
    });
    expect(await screen.findByText('Call patient with results')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    });
    expect(await screen.findByText('No open tasks assigned to you.')).toBeInTheDocument();
  });
});
