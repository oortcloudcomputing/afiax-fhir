// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import type { ChargeItem, Encounter, Invoice, Organization, Patient, PaymentNotice } from '@medplum/fhirtypes';
import { MockClient } from '@medplum/mock';
import { act, fireEvent, renderWithMedplum, screen } from '../test-utils/render';
import { KenyaInvoicePaymentExtension, KenyaReceiptNumberSystem } from './kenya-cashier';
import { KenyaCashierTill } from './KenyaCashierTill';
import { KenyaCashierToday } from './KenyaCashierToday';

async function seed(medplum: MockClient): Promise<{ patient: Patient; invoice: Invoice }> {
  const facility = await medplum.createResource<Organization>({ resourceType: 'Organization', name: 'Afya Clinic' });
  const patient = await medplum.createResource<Patient>({
    resourceType: 'Patient',
    name: [{ given: ['Akinyi'], family: 'Odhiambo' }],
  });
  const visit = (): Promise<Encounter> =>
    medplum.createResource<Encounter>({
      resourceType: 'Encounter',
      status: 'finished',
      class: { code: 'AMB' },
      subject: { reference: `Patient/${patient.id}` },
      serviceProvider: { reference: `Organization/${facility.id}` },
    });
  const toBill = await visit();
  const billed = await visit();
  await medplum.createResource<ChargeItem>({
    resourceType: 'ChargeItem',
    status: 'billable',
    code: { text: 'Consultation' },
    subject: { reference: `Patient/${patient.id}` },
    context: { reference: `Encounter/${toBill.id}` },
    enteredDate: new Date().toISOString(),
    priceOverride: { value: 500, currency: 'KES' },
  });
  const invoice = await medplum.createResource<Invoice>({
    resourceType: 'Invoice',
    status: 'issued',
    identifier: [{ value: 'INV-1' }],
    subject: { reference: `Patient/${patient.id}` },
    issuer: { reference: `Organization/${facility.id}` },
    date: new Date().toISOString(),
    totalGross: { value: 1200, currency: 'KES' },
    note: [{ text: `Bill for Encounter/${billed.id}` }],
  });
  return { patient, invoice };
}

describe('KenyaCashierToday', () => {
  test('lists visits to bill and bills to pay, and opens the bill beside the list', async () => {
    const medplum = new MockClient();
    await seed(medplum);
    await act(async () => {
      renderWithMedplum(medplum, <KenyaCashierToday />);
    });
    expect(await screen.findByText('All (2)')).toBeInTheDocument();
    expect(screen.getByText('1 charge(s), KES 500')).toBeInTheDocument();
    expect(screen.getByText('Owes KES 1,200')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByText('To pay (1)'));
    });
    expect(screen.queryByText('1 charge(s), KES 500')).not.toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Take payment' }));
    });
    expect(await screen.findByTestId('kenya-visit-billing')).toBeInTheDocument();
    expect(screen.getByText('Insurance cover')).toBeInTheDocument();
  });
});

describe('KenyaCashierTill', () => {
  test("shows today's payments by method", async () => {
    const medplum = new MockClient();
    const { invoice } = await seed(medplum);
    const profile = medplum.getProfile();
    await medplum.createResource<PaymentNotice>({
      resourceType: 'PaymentNotice',
      status: 'active',
      identifier: [{ system: KenyaReceiptNumberSystem, value: 'RCT-20261130-ABC123' }],
      request: { reference: `Invoice/${invoice.id}` },
      created: new Date().toISOString(),
      payment: { display: 'Patient mobile money payment' },
      recipient: { reference: 'Organization/f1' },
      amount: { value: 700, currency: 'KES' },
      paymentStatus: { coding: [{ code: 'paid' }] },
      extension: [
        {
          url: KenyaInvoicePaymentExtension,
          extension: [
            { url: 'method', valueCoding: { code: 'MOBILE-MONEY' } },
            { url: 'transactionRef', valueString: 'QK12AB' },
            { url: 'cashier', valueReference: { reference: `${profile?.resourceType}/${profile?.id}` } },
          ],
        },
      ],
    });
    await act(async () => {
      renderWithMedplum(medplum, <KenyaCashierTill />);
    });
    expect(await screen.findByText('RCT-20261130-ABC123')).toBeInTheDocument();
    expect(screen.getByText('M-Pesa (1)')).toBeInTheDocument();
    expect(screen.getByText('M-Pesa QK12AB')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print till summary' })).toBeInTheDocument();
  });
});
