// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { KenyaDepartmentSystem } from '@medplum/core';
import type { Patient, ServiceRequest, Task } from '@medplum/fhirtypes';
import { MockClient } from '@medplum/mock';
import { act, fireEvent, renderWithMedplum, screen, waitFor } from '../test-utils/render';
import { KenyaLabWorkspace } from './KenyaLabWorkspace';

async function seed(medplum: MockClient): Promise<Task> {
  const patient = await medplum.createResource<Patient>({
    resourceType: 'Patient',
    name: [{ given: ['Otieno'], family: 'Ouma' }],
  });
  const order = await medplum.createResource<ServiceRequest>({
    resourceType: 'ServiceRequest',
    status: 'active',
    intent: 'order',
    subject: { reference: `Patient/${patient.id}` },
    code: { text: 'Malaria mRDT' },
  });
  return medplum.createResource<Task>({
    resourceType: 'Task',
    status: 'requested',
    intent: 'order',
    priority: 'urgent',
    description: 'Laboratory: Malaria mRDT',
    focus: { reference: `ServiceRequest/${order.id}` },
    for: { reference: `Patient/${patient.id}` },
    performerType: [{ coding: [{ system: KenyaDepartmentSystem, code: 'laboratory' }] }],
    authoredOn: new Date().toISOString(),
  });
}

describe('KenyaLabWorkspace', () => {
  test('collect specimen, then enter and release the result', async () => {
    const medplum = new MockClient();
    const task = await seed(medplum);
    await act(async () => {
      renderWithMedplum(medplum, <KenyaLabWorkspace />);
    });
    expect(await screen.findByText('To collect (1)')).toBeInTheDocument();
    expect(screen.getByText('Malaria mRDT')).toBeInTheDocument();
    expect(screen.getByText('urgent')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Collect specimen' }));
    });
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Specimen collected' }));
    });
    expect(await screen.findByText('Awaiting result (1)')).toBeInTheDocument();
    await waitFor(async () => {
      expect((await medplum.readResource('Task', task.id as string)).businessStatus?.text).toBe('specimen collected');
    });

    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Enter result' }));
    });
    await act(async () => {
      fireEvent.change(await screen.findByLabelText('Malaria parasites'), { target: { value: 'Positive' } });
    });
    expect(screen.getByText('Abnormal')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Release result' }));
    });
    await waitFor(async () => {
      expect((await medplum.readResource('Task', task.id as string)).status).toBe('completed');
    });
    expect(await screen.findByText('Done today (1)')).toBeInTheDocument();
  });
});
