// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import type { ChargeItem, Claim, Invoice, PaymentNotice } from '@medplum/fhirtypes';
import {
  buildCashierQueue,
  buildTillSummaryHtml,
  buildVisitReceiptHtml,
  getInvoiceEncounterRef,
  KenyaClaimInvoiceSystem,
  KenyaInvoicePaymentExtension,
  KenyaReceiptNumberSystem,
  nairobiDayStart,
  summariseTill,
} from './kenya-cashier';

const charge = (
  id: string,
  encounter: string,
  price: number | undefined,
  status: ChargeItem['status'] = 'billable'
): ChargeItem => ({
  resourceType: 'ChargeItem',
  id,
  status,
  code: { text: `Item ${id}` },
  subject: { reference: 'Patient/p1' },
  context: { reference: `Encounter/${encounter}` },
  enteredDate: `2026-11-30T0${id.length}:00:00Z`,
  priceOverride: price === undefined ? undefined : { value: price, currency: 'KES' },
});

const invoice = (id: string, encounter: string, total: number, status: Invoice['status'] = 'issued'): Invoice => ({
  resourceType: 'Invoice',
  id,
  status,
  identifier: [{ value: `INV-${id}` }],
  subject: { reference: 'Patient/p2' },
  date: '2026-11-30T08:00:00Z',
  totalGross: { value: total, currency: 'KES' },
  lineItem: [
    {
      sequence: 1,
      priceComponent: [
        { type: 'base', code: { text: 'Consultation' }, factor: 1, amount: { value: total, currency: 'KES' } },
      ],
    },
  ],
  note: [{ text: `Bill for Encounter/${encounter}` }],
});

const payment = (
  id: string,
  invoiceId: string,
  amount: number,
  method: string,
  cashier = 'Practitioner/c1'
): PaymentNotice => ({
  resourceType: 'PaymentNotice',
  id,
  status: 'active',
  identifier: [{ system: KenyaReceiptNumberSystem, value: `RCT-${id}` }],
  request: { reference: `Invoice/${invoiceId}` },
  created: `2026-11-30T09:0${id.length}:00Z`,
  provider: { reference: 'Organization/f1' },
  payment: { display: 'Patient payment' },
  recipient: { reference: 'Organization/f1' },
  amount: { value: amount, currency: 'KES' },
  paymentStatus: { coding: [{ code: 'paid' }] },
  extension: [
    {
      url: KenyaInvoicePaymentExtension,
      extension: [
        { url: 'method', valueCoding: { code: method } },
        { url: 'transactionRef', valueString: method === 'CASH' ? undefined : 'QK12AB' },
        { url: 'cashier', valueReference: { reference: cashier } },
      ],
    },
  ],
});

describe('Kenya cashier worklist', () => {
  test('finds the visit a bill is for', () => {
    expect(getInvoiceEncounterRef(invoice('i1', 'e9', 100))).toBe('Encounter/e9');
    expect(getInvoiceEncounterRef({ resourceType: 'Invoice', status: 'issued' })).toBeUndefined();
  });

  test('visits to bill come first, then bills the patient still owes on', () => {
    const rows = buildCashierQueue({
      charges: [charge('a', 'e1', 500), charge('bb', 'e1', undefined), charge('c', 'e2', 200, 'billed')],
      invoices: [invoice('i1', 'e3', 1000), invoice('i2', 'e4', 300, 'balanced'), invoice('i3', 'e5', 800)],
      notices: [payment('n1', 'i1', 400, 'CASH')],
      claims: [
        {
          resourceType: 'Claim',
          status: 'active',
          use: 'claim',
          identifier: [{ system: KenyaClaimInvoiceSystem, value: 'Invoice/i3' }],
          total: { value: 800, currency: 'KES' },
        } as Claim,
      ],
    });
    expect(rows.map((r) => [r.kind, r.encounterRef, r.amount])).toEqual([
      ['to-bill', 'Encounter/e1', 500],
      // i1: 1000 less 400 paid; i2 is paid; i3 is fully claimed from SHA
      ['to-pay', 'Encounter/e3', 600],
    ]);
    expect(rows[0]).toMatchObject({ count: 2, unpriced: 1 });
    expect(rows[1]).toMatchObject({ paid: 400, claimed: 0 });
  });
});

describe('Kenya cashier till', () => {
  const notices = [
    payment('n1', 'i1', 400, 'CASH'),
    payment('n22', 'i2', 250.5, 'MOBILE-MONEY'),
    payment('n333', 'i3', 1000, 'CARD', 'Practitioner/c2'),
    { ...payment('n4', 'i4', 99, 'CASH'), status: 'cancelled' } as PaymentNotice,
  ];

  test('sums the day by method, for one cashier or all', () => {
    const all = summariseTill(notices);
    expect(all.total).toBe(1650.5);
    expect(all.byMethod.CASH).toEqual({ count: 1, total: 400 });
    expect(all.byMethod['MOBILE-MONEY']).toEqual({ count: 1, total: 250.5 });
    expect(all.receipts[0].receiptNumber).toBe('RCT-n333');
    const mine = summariseTill(notices, 'Practitioner/c1');
    expect(mine.total).toBe(650.5);
    expect(mine.byMethod.CARD).toBeUndefined();
  });

  test('prints the summary and a visit receipt', () => {
    const html = buildTillSummaryHtml('Afya <Clinic>', '30 Nov 2026', summariseTill(notices), 'Wanjiku');
    expect(html).toContain('Afya &lt;Clinic&gt;');
    expect(html).toContain('KES 1,650.50');
    expect(html).toContain('M-Pesa (1)');
    const receipt = buildVisitReceiptHtml({
      facility: 'Afya Clinic',
      patient: 'Akinyi Odhiambo',
      invoice: invoice('i1', 'e1', 1000),
      receiptNumber: 'RCT-1',
      paidAt: '2026-11-30T09:00:00Z',
      amount: 400,
      method: 'Cash',
      balance: 600,
    });
    expect(receipt).toContain('Consultation');
    expect(receipt).toContain('Bill INV-i1');
    expect(receipt).toContain('600.00');
  });

  test('the day starts at midnight in Nairobi', () => {
    expect(nairobiDayStart(new Date('2026-11-30T22:30:00Z'))).toBe('2026-11-30T21:00:00.000Z');
    expect(nairobiDayStart(new Date('2026-11-30T05:00:00Z'), 7)).toBe('2026-11-22T21:00:00.000Z');
  });
});
