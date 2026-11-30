// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { KenyaDepartmentSystem } from '@medplum/core';
import type { Communication, DiagnosticReport, Patient, Practitioner, ServiceRequest, Task } from '@medplum/fhirtypes';
import { MockClient } from '@medplum/mock';
import type { QueueItem } from '../queues/queue-items';
import {
  buildLabReportHtml,
  collectSpecimen,
  compareLabItems,
  flagLabResult,
  getLabStage,
  getLabTemplate,
  newAccessionNumber,
  releaseLabResult,
} from './kenya-lab';

async function labItem(medplum: MockClient, test = 'Haemoglobin (Hb)'): Promise<QueueItem> {
  const clinician = await medplum.createResource<Practitioner>({
    resourceType: 'Practitioner',
    name: [{ family: 'Kamau' }],
  });
  const patient = await medplum.createResource<Patient>({
    resourceType: 'Patient',
    name: [{ given: ['Wanjiru'], family: 'Njeri' }],
  });
  const order = await medplum.createResource<ServiceRequest>({
    resourceType: 'ServiceRequest',
    status: 'active',
    intent: 'order',
    subject: { reference: `Patient/${patient.id}` },
    requester: { reference: `Practitioner/${clinician.id}` },
    code: { text: test },
  });
  const task = await medplum.createResource<Task>({
    resourceType: 'Task',
    status: 'requested',
    intent: 'order',
    priority: 'routine',
    description: `Laboratory: ${test}`,
    focus: { reference: `ServiceRequest/${order.id}` },
    for: { reference: `Patient/${patient.id}` },
    requester: { reference: `Practitioner/${clinician.id}` },
    performerType: [{ coding: [{ system: KenyaDepartmentSystem, code: 'laboratory' }] }],
    authoredOn: new Date().toISOString(),
  });
  return { task, order, patient };
}

describe('lab templates and flags', () => {
  test('picks the common test from the order name, whole words for short names', () => {
    expect(getLabTemplate('Haemoglobin (Hb)').analytes[0].name).toBe('Haemoglobin');
    expect(getLabTemplate('Full Blood Count').analytes).toHaveLength(5);
    expect(getLabTemplate('Malaria mRDT').analytes[0].options).toContain('Positive');
    expect(getLabTemplate('Urinalysis').specimen).toBe('Urine');
    expect(getLabTemplate('HIV rapid test').analytes[0].name).toBe('HIV test');
    expect(getLabTemplate('Thyroid function').analytes).toEqual([{ name: 'Thyroid function' }]);
  });

  test('flags low, high, critical and abnormal results', () => {
    const hb = getLabTemplate('Hb').analytes[0];
    expect(flagLabResult({ analyte: hb, value: '13' })).toBe('N');
    expect(flagLabResult({ analyte: hb, value: '9.5' })).toBe('L');
    expect(flagLabResult({ analyte: hb, value: '6' })).toBe('LL');
    expect(flagLabResult({ analyte: hb, value: '' })).toBeUndefined();
    const malaria = getLabTemplate('malaria').analytes[0];
    expect(flagLabResult({ analyte: malaria, value: 'Positive' })).toBe('A');
    expect(flagLabResult({ analyte: malaria, value: 'Negative' })).toBe('N');
  });

  test('stat orders come first, then the oldest', () => {
    const t = (priority: Task['priority'], authoredOn: string): QueueItem => ({
      task: { resourceType: 'Task', status: 'requested', intent: 'order', priority, authoredOn },
    });
    const sorted = [
      t('routine', '2026-11-30T06:00:00Z'),
      t('stat', '2026-11-30T08:00:00Z'),
      t('routine', '2026-11-30T05:00:00Z'),
    ].sort(compareLabItems);
    expect(sorted.map((i) => i.task.authoredOn)).toEqual([
      '2026-11-30T08:00:00Z',
      '2026-11-30T05:00:00Z',
      '2026-11-30T06:00:00Z',
    ]);
  });

  test('accession numbers are dated in Nairobi time', () => {
    expect(newAccessionNumber(new Date('2026-11-30T22:15:30Z'))).toMatch(/^LAB-261201-011530[A-Z]{2}$/);
  });
});

describe('collect and release', () => {
  test('collecting records the specimen; releasing completes the order with a final report', async () => {
    const medplum = new MockClient();
    const item = await labItem(medplum);
    expect(getLabStage(item.task)).toBe('to-collect');

    const { specimen, task } = await collectSpecimen(medplum, item, 'Blood');
    expect(specimen.accessionIdentifier?.value).toMatch(/^LAB-/);
    expect(specimen.request?.[0].reference).toBe(`ServiceRequest/${item.order?.id}`);
    expect(getLabStage(task)).toBe('awaiting-result');

    const template = getLabTemplate('Hb');
    const released = await releaseLabResult(
      medplum,
      { ...item, task },
      [{ analyte: template.analytes[0], value: '10.2' }],
      'Mild anaemia'
    );
    expect(released.task.status).toBe('completed');
    expect(released.report.status).toBe('final');
    expect(released.report.basedOn?.[0].reference).toBe(`ServiceRequest/${item.order?.id}`);
    expect(released.observations[0].valueQuantity).toEqual({ value: 10.2, unit: 'g/dL' });
    expect(released.observations[0].interpretation?.[0].coding?.[0].code).toBe('L');
    expect(released.alert).toBeUndefined();
    const found = await medplum.searchResources('DiagnosticReport', { 'based-on': `ServiceRequest/${item.order?.id}` });
    expect(found).toHaveLength(1);
  });

  test('a critical value sends the ordering clinician an urgent message', async () => {
    const medplum = new MockClient();
    const item = await labItem(medplum);
    const { task } = await collectSpecimen(medplum, item, 'Blood');
    const hb = getLabTemplate('Hb').analytes[0];
    const released = await releaseLabResult(medplum, { ...item, task }, [{ analyte: hb, value: '5.1' }], '');
    expect(released.alert?.priority).toBe('stat');
    expect(released.alert?.recipient?.[0].reference).toBe(item.order?.requester?.reference);
    expect((released.alert as Communication).payload?.[0].contentString).toContain('Haemoglobin 5.1 g/dL');
    expect(released.task.businessStatus?.text).toBe('result released (critical)');
    expect((released.report as DiagnosticReport).conclusion).toBe('Critical result: clinician informed');
  });

  test('releasing with no values is refused', async () => {
    const medplum = new MockClient();
    const item = await labItem(medplum);
    await expect(releaseLabResult(medplum, item, [{ analyte: { name: 'Hb' }, value: ' ' }], '')).rejects.toThrow(
      'Enter at least one result'
    );
  });

  test('the printed report escapes text and shows flags', () => {
    const html = buildLabReportHtml({
      facility: 'Afya <Clinic>',
      patient: 'Wanjiru Njeri',
      test: 'Haemoglobin',
      issuedAt: '2026-11-30T08:00:00Z',
      observations: [
        {
          resourceType: 'Observation',
          status: 'final',
          code: { text: 'Haemoglobin' },
          valueQuantity: { value: 6, unit: 'g/dL' },
          interpretation: [{ coding: [{ code: 'LL' }], text: 'Critical low' }],
          referenceRange: [{ text: '12–17.5 g/dL' }],
        },
      ],
    });
    expect(html).toContain('Afya &lt;Clinic&gt;');
    expect(html).toContain('6 g/dL');
    expect(html).toContain('Critical low');
  });
});
