// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
//
// The cashier workspace (UX phase 3): the till's worklist and its end-of-day summary.
//
// Worklist: visits with unbilled charges (Create bill) and issued bills the patient still owes on
// (Take payment). What the patient owes matches Invoice/$kenya-payment: the bill, less what is
// claimed from SHA on active claims, less what was paid. A bill fully covered by an SHA claim is
// waiting for SHA, not for the patient, so it leaves the worklist.
//
// Till: the day's PaymentNotices (receipts) by payment method, for counting the drawer and the
// M-Pesa statement at closing.

import type { ChargeItem, Claim, Invoice, Patient, PaymentNotice } from '@medplum/fhirtypes';
import { money } from '../pharmacy/counter-receipt';
import { escapeHtml } from '../pharmacy/dispense-label';

/** Identifier on a Claim made from a bill (server claim-from-invoice.ts): value = "Invoice/id". */
export const KenyaClaimInvoiceSystem = 'https://afiax.africa/kenya/identifier/claim-invoice';
/** Extension on a PaymentNotice carrying the method, the till reference and the cashier (server invoice-payment.ts). */
export const KenyaInvoicePaymentExtension = 'https://afiax.africa/fhir/StructureDefinition/kenya-invoice-payment';
/** Receipt numbers issued by $kenya-payment. */
export const KenyaReceiptNumberSystem = 'https://afiax.africa/kenya/identifier/receipt-number';

/** How far back the worklist looks for unbilled charges. */
export const CashierUnbilledDays = 7;

export type CashierRowKind = 'to-bill' | 'to-pay';

export interface CashierRow {
  readonly kind: CashierRowKind;
  /** "Encounter/id": the visit the drawer opens. */
  readonly encounterRef: string;
  readonly patientRef: string;
  /** To bill: the unbilled charges' total. To pay: what the patient still owes. */
  readonly amount: number;
  /** To bill: unbilled charges. To pay: bill lines. */
  readonly count: number;
  /** Charges that have no price yet (the bill cannot be made until they do). */
  readonly unpriced: number;
  readonly invoice?: Invoice;
  /** Part of the bill claimed from SHA. */
  readonly claimed: number;
  readonly paid: number;
  /** When the charge was raised or the bill issued. */
  readonly since?: string;
}

const cents = (n: number): number => Math.round(n * 100);

/**
 * The visit a bill is for, from the note $kenya-invoice writes ("Bill for Encounter/id").
 * @param invoice - The bill.
 * @returns "Encounter/id", or undefined for a bill not made from a visit.
 */
export function getInvoiceEncounterRef(invoice: Invoice): string | undefined {
  for (const note of invoice.note ?? []) {
    const match = /^Bill for (Encounter\/[A-Za-z0-9\-.]+)$/.exec(note.text ?? '');
    if (match) {
      return match[1];
    }
  }
  return undefined;
}

/**
 * What has been paid on a bill: its active, paid PaymentNotices.
 * @param notices - PaymentNotices whose request is the bill.
 * @returns The amount, in KES.
 */
export function getPaidAmount(notices: readonly PaymentNotice[]): number {
  return (
    notices
      .filter((n) => n.status === 'active' && n.paymentStatus?.coding?.some((c) => c.code === 'paid'))
      .reduce((sum, n) => sum + cents(n.amount?.value ?? 0), 0) / 100
  );
}

/**
 * What is claimed from SHA on a bill: the totals of its active claims (not pre-authorisations).
 * @param claims - Claims made from the bill.
 * @returns The amount, in KES.
 */
export function getClaimedAmount(claims: readonly Claim[]): number {
  return (
    claims
      .filter((c) => c.status === 'active' && (c.use ?? 'claim') === 'claim')
      .reduce((sum, c) => sum + cents(c.total?.value ?? 0), 0) / 100
  );
}

export interface CashierQueueInput {
  /** Recent charges (any status; only billable ones count). */
  readonly charges: readonly ChargeItem[];
  /** Issued bills. */
  readonly invoices: readonly Invoice[];
  /** PaymentNotices against those bills. */
  readonly notices: readonly PaymentNotice[];
  /** Claims made from those bills. */
  readonly claims: readonly Claim[];
}

/**
 * Builds the cashier's worklist: visits to bill first, then bills to take payment on, oldest first.
 * @param input - Charges, bills, payments and claims.
 * @returns The rows.
 */
export function buildCashierQueue(input: CashierQueueInput): CashierRow[] {
  const toBill = new Map<
    string,
    { patientRef: string; total: number; count: number; unpriced: number; since?: string }
  >();
  for (const charge of input.charges) {
    const encounterRef = charge.context?.reference;
    if (charge.status !== 'billable' || !encounterRef?.startsWith('Encounter/')) {
      continue;
    }
    const row = toBill.get(encounterRef) ?? {
      patientRef: charge.subject?.reference ?? '',
      total: 0,
      count: 0,
      unpriced: 0,
    };
    row.count++;
    if (typeof charge.priceOverride?.value === 'number') {
      row.total += cents(charge.priceOverride.value);
    } else {
      row.unpriced++;
    }
    const since = charge.enteredDate ?? charge.meta?.lastUpdated;
    if (since && (!row.since || since < row.since)) {
      row.since = since;
    }
    toBill.set(encounterRef, row);
  }

  const rows: CashierRow[] = [...toBill.entries()].map(([encounterRef, r]) => ({
    kind: 'to-bill',
    encounterRef,
    patientRef: r.patientRef,
    amount: r.total / 100,
    count: r.count,
    unpriced: r.unpriced,
    claimed: 0,
    paid: 0,
    since: r.since,
  }));

  for (const invoice of input.invoices) {
    const encounterRef = getInvoiceEncounterRef(invoice);
    if (invoice.status !== 'issued' || !encounterRef) {
      continue;
    }
    const ref = `Invoice/${invoice.id}`;
    const paid = getPaidAmount(input.notices.filter((n) => n.request?.reference === ref));
    const claimed = getClaimedAmount(
      input.claims.filter((c) => c.identifier?.some((i) => i.system === KenyaClaimInvoiceSystem && i.value === ref))
    );
    const due = (cents(invoice.totalGross?.value ?? 0) - cents(claimed) - cents(paid)) / 100;
    if (due <= 0) {
      continue;
    }
    rows.push({
      kind: 'to-pay',
      encounterRef,
      patientRef: invoice.subject?.reference ?? '',
      amount: due,
      count: invoice.lineItem?.length ?? 0,
      unpriced: 0,
      invoice,
      claimed,
      paid,
      since: invoice.date,
    });
  }

  const order: Record<CashierRowKind, number> = { 'to-bill': 0, 'to-pay': 1 };
  return rows.sort((a, b) => order[a.kind] - order[b.kind] || (a.since ?? '').localeCompare(b.since ?? ''));
}

/** Payment methods as the till counts them (DHA payment-method-cs codes). */
export const TillMethods = [
  { code: 'CASH', label: 'Cash' },
  { code: 'MOBILE-MONEY', label: 'M-Pesa' },
  { code: 'CARD', label: 'Card' },
] as const;

export interface TillReceipt {
  readonly id: string;
  readonly receiptNumber: string;
  readonly created?: string;
  readonly amount: number;
  readonly method: string;
  readonly transactionRef?: string;
  readonly cashierRef?: string;
  readonly invoiceRef?: string;
}

export interface TillSummary {
  readonly receipts: TillReceipt[];
  /** Total by DHA method code. */
  readonly byMethod: Record<string, { count: number; total: number }>;
  readonly total: number;
}

/**
 * Reads one patient payment (a $kenya-payment PaymentNotice) as a till receipt.
 * @param notice - The PaymentNotice.
 * @returns The receipt.
 */
export function toTillReceipt(notice: PaymentNotice): TillReceipt {
  const ext = notice.extension?.find((e) => e.url === KenyaInvoicePaymentExtension)?.extension ?? [];
  return {
    id: notice.id ?? '',
    receiptNumber:
      notice.identifier?.find((i) => i.system === KenyaReceiptNumberSystem)?.value ?? (notice.id as string),
    created: notice.created,
    amount: notice.amount?.value ?? 0,
    method: ext.find((e) => e.url === 'method')?.valueCoding?.code ?? 'OTHER',
    transactionRef: ext.find((e) => e.url === 'transactionRef')?.valueString,
    cashierRef: ext.find((e) => e.url === 'cashier')?.valueReference?.reference,
    invoiceRef: notice.request?.reference,
  };
}

/**
 * Sums the day's patient payments by method.
 * @param notices - The day's PaymentNotices.
 * @param cashierRef - Only this cashier's receipts ("Practitioner/id"); all when undefined.
 * @returns The summary, receipts newest first.
 */
export function summariseTill(notices: readonly PaymentNotice[], cashierRef?: string): TillSummary {
  const receipts = notices
    .filter((n) => n.status === 'active' && n.extension?.some((e) => e.url === KenyaInvoicePaymentExtension))
    .map(toTillReceipt)
    .filter((r) => !cashierRef || r.cashierRef === cashierRef)
    .sort((a, b) => (b.created ?? '').localeCompare(a.created ?? ''));
  const byMethod: Record<string, { count: number; total: number }> = {};
  let total = 0;
  for (const r of receipts) {
    const m = (byMethod[r.method] ??= { count: 0, total: 0 });
    m.count++;
    m.total = (cents(m.total) + cents(r.amount)) / 100;
    total += cents(r.amount);
  }
  return { receipts, byMethod, total: total / 100 };
}

/**
 * The start of today in Nairobi, as an instant, for searches ("created=ge…").
 * @param now - The clock.
 * @param daysBack - Days before today.
 * @returns e.g. "2026-11-29T21:00:00.000Z".
 */
export function nairobiDayStart(now: Date = new Date(), daysBack = 0): string {
  const day = now.toLocaleString('sv-SE', { timeZone: 'Africa/Nairobi' }).slice(0, 10);
  const start = new Date(`${day}T00:00:00+03:00`);
  start.setUTCDate(start.getUTCDate() - daysBack);
  return start.toISOString();
}

/**
 * A patient's name for the till ("Given Family").
 * @param patient - The patient.
 * @returns The name.
 */
export function cashierPatientName(patient: Patient | undefined): string {
  const name = patient?.name?.[0];
  return [name?.given?.join(' '), name?.family].filter(Boolean).join(' ') || 'Unknown patient';
}

export interface VisitReceipt {
  readonly facility: string;
  readonly patient: string;
  readonly invoice: Invoice;
  readonly receiptNumber: string;
  readonly paidAt: string;
  readonly amount: number;
  readonly method: string;
  readonly reference?: string;
  readonly balance: number;
  readonly servedBy?: string;
}

/**
 * The receipt for a visit payment, printed on an 80 mm roll like the pharmacy counter receipt.
 * @param r - The payment.
 * @returns The HTML.
 */
export function buildVisitReceiptHtml(r: VisitReceipt): string {
  const when = new Date(r.paidAt).toLocaleString('en-KE', {
    timeZone: 'Africa/Nairobi',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const rows = (r.invoice.lineItem ?? [])
    .map((l) => {
      const c = l.priceComponent?.[0];
      const name = c?.code?.text ?? c?.code?.coding?.[0]?.display ?? 'Item';
      return `<tr><td>${escapeHtml(name)}${c?.factor && c.factor !== 1 ? `<br><small>× ${c.factor}</small>` : ''}</td><td class="n">${money(c?.amount?.value ?? 0)}</td></tr>`;
    })
    .join('');
  const bill = r.invoice.identifier?.[0]?.value ?? r.invoice.id ?? '';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(r.receiptNumber)}</title><style>
@page { size: 80mm auto; margin: 4mm; }
body { font-family: system-ui, sans-serif; font-size: 9pt; width: 72mm; margin: 0; }
h1 { font-size: 11pt; margin: 0 0 2mm; text-align: center; }
p { margin: 0 0 2mm; text-align: center; }
table { width: 100%; border-collapse: collapse; }
td { padding: 1mm 0; vertical-align: top; }
.n { text-align: right; white-space: nowrap; }
.total td { border-top: 1px solid #000; font-weight: bold; font-size: 10pt; }
small { color: #444; }
</style></head><body>
<h1>${escapeHtml(r.facility)}</h1>
<p>${escapeHtml(when)}<br>Receipt ${escapeHtml(r.receiptNumber)}<br>Bill ${escapeHtml(bill)}<br>${escapeHtml(r.patient)}</p>
<table>${rows}
<tr class="total"><td>Bill total KES</td><td class="n">${money(r.invoice.totalGross?.value ?? 0)}</td></tr>
<tr><td>Paid by ${escapeHtml(r.method)}${r.reference ? ` (${escapeHtml(r.reference)})` : ''}</td><td class="n">${money(r.amount)}</td></tr>
<tr><td>Balance</td><td class="n">${money(r.balance)}</td></tr>
</table>
${r.servedBy ? `<p>Served by ${escapeHtml(r.servedBy)}</p>` : ''}
<p>Thank you.</p>
</body></html>`;
}

/**
 * The end-of-day till summary, printed on A4 or the receipt roll.
 * @param facility - The facility name.
 * @param day - The day, e.g. "30 Nov 2026".
 * @param summary - The till summary.
 * @param cashier - The cashier's name, when the summary is one cashier's.
 * @returns The HTML.
 */
export function buildTillSummaryHtml(facility: string, day: string, summary: TillSummary, cashier?: string): string {
  const methodRows = TillMethods.map(
    (m) =>
      `<tr><td>${m.label} (${summary.byMethod[m.code]?.count ?? 0})</td><td class="n">${money(summary.byMethod[m.code]?.total ?? 0)}</td></tr>`
  ).join('');
  const receiptRows = summary.receipts
    .map((r) => {
      const time = r.created
        ? new Date(r.created).toLocaleTimeString('en-KE', {
            timeZone: 'Africa/Nairobi',
            hour: '2-digit',
            minute: '2-digit',
          })
        : '';
      const label = TillMethods.find((m) => m.code === r.method)?.label ?? r.method;
      return `<tr><td>${escapeHtml(time)} ${escapeHtml(r.receiptNumber)}<br><small>${escapeHtml(label)}${r.transactionRef ? ` ${escapeHtml(r.transactionRef)}` : ''}</small></td><td class="n">${money(r.amount)}</td></tr>`;
    })
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Till summary ${escapeHtml(day)}</title><style>
@page { margin: 8mm; }
body { font-family: system-ui, sans-serif; font-size: 10pt; max-width: 120mm; margin: 0 auto; }
h1 { font-size: 13pt; margin: 0 0 2mm; }
h2 { font-size: 11pt; margin: 4mm 0 1mm; }
table { width: 100%; border-collapse: collapse; }
td { padding: 1mm 0; vertical-align: top; border-bottom: 1px solid #ddd; }
.n { text-align: right; white-space: nowrap; }
.total td { border-top: 2px solid #000; font-weight: bold; }
small { color: #444; }
</style></head><body>
<h1>${escapeHtml(facility)}: till summary</h1>
<p>${escapeHtml(day)}${cashier ? ` · ${escapeHtml(cashier)}` : ' · all cashiers'}</p>
<h2>By payment method</h2>
<table>${methodRows}<tr class="total"><td>Total (${summary.receipts.length} receipts)</td><td class="n">KES ${money(summary.total)}</td></tr></table>
<h2>Receipts</h2>
<table>${receiptRows || '<tr><td>No payments</td><td></td></tr>'}</table>
<p>Counted by: ____________________ &nbsp; Checked by: ____________________</p>
</body></html>`;
}
