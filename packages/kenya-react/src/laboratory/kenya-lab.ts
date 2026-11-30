// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
//
// The laboratory workspace (UX phase 3, after Epic Beaker and Oracle PathNet): each lab order moves
//   To collect (Task requested/accepted) → Collect specimen (Specimen, Task in progress)
//   → Enter result (Observations + a final DiagnosticReport based on the order, Task completed).
// The completed Task is what puts the result in the ordering clinician's inbox. A critical result
// also sends the clinician an urgent message, so it cannot wait in a list.
//
// Analytes are recorded by name (Observation.code.text): Kenya codes orders from KNHTS
// Investigations, which names the test, not its parts. Reference ranges are adult defaults that the
// lab confirms against its own analyser.

import type { MedplumClient, WithId } from '@medplum/core';
import { createReference, getReferenceString } from '@medplum/core';
import type {
  Communication,
  DiagnosticReport,
  Encounter,
  Observation,
  Patient,
  Reference,
  ServiceRequest,
  Specimen,
  Task,
} from '@medplum/fhirtypes';
import { escapeHtml } from '../pharmacy/dispense-label';
import type { QueueItem } from '../queues/queue-items';

/** Accession numbers given at collection (Specimen.accessionIdentifier). */
export const KenyaLabAccessionSystem = 'https://afiax.africa/kenya/lab-accession';
export const InterpretationSystem = 'http://terminology.hl7.org/CodeSystem/v3-ObservationInterpretation';
const DiagnosticServiceSystem = 'http://terminology.hl7.org/CodeSystem/v2-0074';
const ObservationCategorySystem = 'http://terminology.hl7.org/CodeSystem/observation-category';

/** Task.businessStatus once the specimen is in the lab. */
export const SpecimenCollectedStatus = 'specimen collected';
/** Task.businessStatus once the result is released. */
export const ResultReleasedStatus = 'result released';

export const SpecimenTypes = ['Blood', 'Urine', 'Stool', 'Sputum', 'Swab', 'CSF', 'Other'] as const;
export type SpecimenType = (typeof SpecimenTypes)[number];

export interface LabAnalyte {
  readonly name: string;
  readonly unit?: string;
  readonly low?: number;
  readonly high?: number;
  /** Below this the result is critical (call the clinician). */
  readonly criticalLow?: number;
  /** Above this the result is critical. */
  readonly criticalHigh?: number;
  /** A result picked from a list (Negative/Positive...), instead of a number. */
  readonly options?: readonly string[];
  /** Options that are abnormal. */
  readonly abnormal?: readonly string[];
}

export interface LabTestTemplate {
  /** Words in the order name that pick this template (lower case). */
  readonly match: readonly string[];
  readonly specimen: SpecimenType;
  readonly analytes: readonly LabAnalyte[];
}

const posNeg = { options: ['Negative', 'Positive'], abnormal: ['Positive'] };
const dipstick = { options: ['Negative', 'Trace', '+', '++', '+++'], abnormal: ['+', '++', '+++'] };
const hb: LabAnalyte = { name: 'Haemoglobin', unit: 'g/dL', low: 12, high: 17.5, criticalLow: 7, criticalHigh: 20 };

/** Common Kenyan outpatient tests, most specific first. */
export const LabTestTemplates: readonly LabTestTemplate[] = [
  {
    match: ['full blood', 'haemogram', 'hemogram', 'cbc', 'fbc'],
    specimen: 'Blood',
    analytes: [
      { name: 'White cell count', unit: '×10⁹/L', low: 4, high: 11, criticalLow: 2, criticalHigh: 30 },
      hb,
      { name: 'Platelets', unit: '×10⁹/L', low: 150, high: 400, criticalLow: 50, criticalHigh: 1000 },
      { name: 'Neutrophils', unit: '%', low: 40, high: 75 },
      { name: 'Lymphocytes', unit: '%', low: 20, high: 45 },
    ],
  },
  { match: ['haemoglobin', 'hemoglobin', 'hb'], specimen: 'Blood', analytes: [hb] },
  {
    match: ['malaria', 'mrdt', 'bs for mps', 'blood slide'],
    specimen: 'Blood',
    analytes: [
      { name: 'Malaria parasites', ...posNeg },
      { name: 'Parasite density', unit: '/µL' },
    ],
  },
  {
    match: ['fasting blood sugar', 'fasting glucose', 'fbs'],
    specimen: 'Blood',
    analytes: [{ name: 'Fasting glucose', unit: 'mmol/L', low: 3.9, high: 5.5, criticalLow: 2.5, criticalHigh: 25 }],
  },
  {
    match: ['glucose', 'blood sugar', 'rbs'],
    specimen: 'Blood',
    analytes: [{ name: 'Random glucose', unit: 'mmol/L', low: 3.9, high: 7.8, criticalLow: 2.5, criticalHigh: 25 }],
  },
  {
    match: ['urinalysis', 'urine analysis', 'urine dipstick'],
    specimen: 'Urine',
    analytes: [
      { name: 'Protein', ...dipstick },
      { name: 'Glucose', ...dipstick },
      { name: 'Ketones', ...dipstick },
      { name: 'Leucocytes', ...dipstick },
      { name: 'Nitrites', ...posNeg },
      { name: 'Blood', ...dipstick },
      { name: 'pH', low: 4.5, high: 8 },
      { name: 'Specific gravity', low: 1.005, high: 1.03 },
    ],
  },
  {
    match: ['pregnancy', 'hcg'],
    specimen: 'Urine',
    analytes: [{ name: 'Pregnancy test (hCG)', options: ['Negative', 'Positive'] }],
  },
  {
    match: ['hiv'],
    specimen: 'Blood',
    analytes: [{ name: 'HIV test', options: ['Non-reactive', 'Reactive', 'Inconclusive'], abnormal: ['Reactive'] }],
  },
  {
    match: ['syphilis', 'vdrl', 'rpr'],
    specimen: 'Blood',
    analytes: [{ name: 'Syphilis', options: ['Non-reactive', 'Reactive'], abnormal: ['Reactive'] }],
  },
  { match: ['widal', 'typhoid', 'salmonella'], specimen: 'Blood', analytes: [{ name: 'Typhoid test', ...posNeg }] },
  { match: ['pylori'], specimen: 'Stool', analytes: [{ name: 'H. pylori antigen', ...posNeg }] },
  { match: ['stool', 'o/c', 'ova'], specimen: 'Stool', analytes: [{ name: 'Stool microscopy' }] },
  {
    match: ['creatinine'],
    specimen: 'Blood',
    analytes: [{ name: 'Creatinine', unit: 'µmol/L', low: 60, high: 110, criticalHigh: 500 }],
  },
  {
    match: ['urea'],
    specimen: 'Blood',
    analytes: [{ name: 'Urea', unit: 'mmol/L', low: 2.5, high: 7.8, criticalHigh: 30 }],
  },
  {
    match: ['sputum', 'genexpert', 'afb', 'tb'],
    specimen: 'Sputum',
    analytes: [{ name: 'TB result', options: ['MTB not detected', 'MTB detected'], abnormal: ['MTB detected'] }],
  },
];

/**
 * The result template for an order: the matching common test, or one free result named after it.
 * @param testName - The order's test name.
 * @returns The template.
 */
export function getLabTemplate(testName: string): LabTestTemplate {
  // Short words (Hb, FBS, HIV) match whole words only
  const name = ` ${testName.toLowerCase().replace(/[^a-z0-9/]+/g, ' ')} `;
  const found = LabTestTemplates.find((t) => t.match.some((m) => name.includes(m.length <= 3 ? ` ${m} ` : m)));
  return found ?? { match: [], specimen: 'Blood', analytes: [{ name: testName }] };
}

/**
 * The test name of a queue item: the order's code text, else the Task description without its category.
 * @param item - The queue item.
 * @returns The test name.
 */
export function labTestName(item: QueueItem): string {
  const order = item.order as ServiceRequest | undefined;
  return (
    order?.code?.text ??
    order?.code?.coding?.[0]?.display ??
    item.task.description?.replace(/^Laboratory:\s*/, '') ??
    'Laboratory test'
  );
}

export type LabStage = 'to-collect' | 'awaiting-result' | 'done';

/**
 * Where a lab order is: waiting for a specimen, in the lab, or released.
 * @param task - The order's Task.
 * @returns The stage.
 */
export function getLabStage(task: Task): LabStage {
  if (task.status === 'completed') {
    return 'done';
  }
  return getTaskSpecimenRef(task) ? 'awaiting-result' : 'to-collect';
}

/**
 * The specimen recorded against an order's Task at collection.
 * @param task - The Task.
 * @returns The Specimen reference, if collected.
 */
export function getTaskSpecimenRef(task: Task): Reference<Specimen> | undefined {
  return task.output?.find((o) => o.valueReference?.reference?.startsWith('Specimen/'))?.valueReference as
    | Reference<Specimen>
    | undefined;
}

/**
 * Lab worklist order: stat, then urgent, then routine; oldest order first within each.
 * @param a - A queue item.
 * @param b - Another.
 * @returns The sort order.
 */
export function compareLabItems(a: QueueItem, b: QueueItem): number {
  const ranks: Record<string, number> = { stat: 0, asap: 1, urgent: 1 };
  const rank = (t: Task): number => ranks[t.priority ?? ''] ?? 2;
  return rank(a.task) - rank(b.task) || (a.task.authoredOn ?? '').localeCompare(b.task.authoredOn ?? '');
}

/**
 * A new accession number: LAB-yymmdd-hhmmss plus two random letters, readable on a tube label.
 * @param now - The collection time.
 * @returns The number.
 */
export function newAccessionNumber(now = new Date()): string {
  const local = now.toLocaleString('sv-SE', { timeZone: 'Africa/Nairobi' }).replace(/\D/g, '');
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const pick = (): string => letters[Math.floor(Math.random() * letters.length)];
  return `LAB-${local.slice(2, 8)}-${local.slice(8, 14)}${pick()}${pick()}`;
}

function me(medplum: MedplumClient): Reference | undefined {
  const profile = medplum.getProfile();
  return profile ? { reference: getReferenceString(profile), display: profileName(medplum) } : undefined;
}

function profileName(medplum: MedplumClient): string | undefined {
  const name = (medplum.getProfile() as Patient | undefined)?.name?.[0];
  return [name?.given?.join(' '), name?.family].filter(Boolean).join(' ') || undefined;
}

/**
 * Records specimen collection: a Specimen for the order, and the Task in progress pointing at it.
 * @param medplum - The client.
 * @param item - The lab queue item.
 * @param type - The specimen type.
 * @param now - The collection time.
 * @returns The Specimen and the updated Task.
 */
export async function collectSpecimen(
  medplum: MedplumClient,
  item: QueueItem,
  type: SpecimenType,
  now = new Date()
): Promise<{ specimen: WithId<Specimen>; task: Task }> {
  const collector = me(medplum);
  const specimen = await medplum.createResource<Specimen>({
    resourceType: 'Specimen',
    status: 'available',
    accessionIdentifier: { system: KenyaLabAccessionSystem, value: newAccessionNumber(now) },
    type: { text: type },
    subject: item.task.for as Specimen['subject'],
    request: item.order?.id ? [{ reference: `ServiceRequest/${item.order.id}` }] : undefined,
    receivedTime: now.toISOString(),
    collection: {
      collectedDateTime: now.toISOString(),
      collector: collector as NonNullable<Specimen['collection']>['collector'],
    },
  });
  const task = await medplum.updateResource<Task>({
    ...item.task,
    status: 'in-progress',
    businessStatus: { text: SpecimenCollectedStatus },
    owner: item.task.owner ?? (collector as Task['owner']),
    lastModified: now.toISOString(),
    output: [...(item.task.output ?? []), { type: { text: 'Specimen' }, valueReference: createReference(specimen) }],
  });
  return { specimen, task };
}

export interface LabResultValue {
  readonly analyte: LabAnalyte;
  /** What the lab entered: a number for a measured analyte, an option or free text otherwise. */
  readonly value: string;
}

export type LabFlag = 'N' | 'L' | 'H' | 'LL' | 'HH' | 'A';

/**
 * Flags a result against its reference and critical limits.
 * @param result - The analyte and value.
 * @returns The flag (LL/HH critical), or undefined when it cannot be judged.
 */
export function flagLabResult(result: LabResultValue): LabFlag | undefined {
  const { analyte } = result;
  const value = result.value.trim();
  if (!value) {
    return undefined;
  }
  if (analyte.options) {
    return analyte.abnormal?.includes(value) ? 'A' : 'N';
  }
  const n = Number(value);
  if (!Number.isFinite(n) || (analyte.low === undefined && analyte.high === undefined)) {
    return undefined;
  }
  if (analyte.criticalLow !== undefined && n < analyte.criticalLow) {
    return 'LL';
  }
  if (analyte.criticalHigh !== undefined && n > analyte.criticalHigh) {
    return 'HH';
  }
  if (analyte.low !== undefined && n < analyte.low) {
    return 'L';
  }
  if (analyte.high !== undefined && n > analyte.high) {
    return 'H';
  }
  return 'N';
}

export const LabFlagLabels: Record<LabFlag, string> = {
  N: 'Normal',
  L: 'Low',
  H: 'High',
  LL: 'Critical low',
  HH: 'Critical high',
  A: 'Abnormal',
};

export function isCriticalFlag(flag: LabFlag | undefined): boolean {
  return flag === 'LL' || flag === 'HH';
}

/**
 * The reference range text shown beside a result, e.g. "12–17.5 g/dL".
 * @param analyte - The analyte.
 * @returns The range, or an empty string.
 */
export function formatRange(analyte: LabAnalyte): string {
  if (analyte.low === undefined && analyte.high === undefined) {
    return '';
  }
  let range = `≤ ${analyte.high}`;
  if (analyte.low !== undefined) {
    range = analyte.high === undefined ? `≥ ${analyte.low}` : `${analyte.low}–${analyte.high}`;
  }
  return analyte.unit ? `${range} ${analyte.unit}` : range;
}

/**
 * Builds the Observation for one analyte.
 * @param result - The analyte and value.
 * @param context - The order, patient, visit, specimen and performer.
 * @returns The Observation to create.
 */
export function buildLabObservation(result: LabResultValue, context: LabResultContext): Observation {
  const { analyte } = result;
  const value = result.value.trim();
  const n = Number(value);
  const numeric = !analyte.options && value !== '' && Number.isFinite(n) && (analyte.unit || analyte.low !== undefined);
  const flag = flagLabResult(result);
  return {
    resourceType: 'Observation',
    status: 'final',
    category: [{ coding: [{ system: ObservationCategorySystem, code: 'laboratory', display: 'Laboratory' }] }],
    code: { text: analyte.name },
    subject: context.subject,
    encounter: context.encounter,
    basedOn: [context.order],
    specimen: context.specimen,
    effectiveDateTime: context.collectedAt ?? context.now,
    issued: context.now,
    performer: context.performer ? [context.performer as NonNullable<Observation['performer']>[number]] : undefined,
    ...(numeric
      ? { valueQuantity: { value: n, ...(analyte.unit ? { unit: analyte.unit } : {}) } }
      : { valueString: value }),
    referenceRange:
      analyte.low !== undefined || analyte.high !== undefined
        ? [
            {
              ...(analyte.low !== undefined ? { low: { value: analyte.low, unit: analyte.unit } } : {}),
              ...(analyte.high !== undefined ? { high: { value: analyte.high, unit: analyte.unit } } : {}),
              text: formatRange(analyte),
            },
          ]
        : undefined,
    interpretation: flag
      ? [
          {
            coding: [{ system: InterpretationSystem, code: flag, display: LabFlagLabels[flag] }],
            text: LabFlagLabels[flag],
          },
        ]
      : undefined,
  };
}

export interface LabResultContext {
  readonly order: Reference<ServiceRequest>;
  readonly subject: Observation['subject'];
  readonly encounter?: Reference<Encounter>;
  readonly specimen?: Reference<Specimen>;
  readonly performer?: Reference;
  readonly collectedAt?: string;
  readonly now: string;
}

export interface ReleasedLabResult {
  readonly report: WithId<DiagnosticReport>;
  readonly observations: WithId<Observation>[];
  readonly task: Task;
  /** The urgent message to the ordering clinician, when a result is critical. */
  readonly alert?: WithId<Communication>;
}

/**
 * Releases a result: one Observation per filled analyte, a final DiagnosticReport based on the order,
 * the Task completed (so it reaches the clinician's inbox) and, for a critical value, an urgent message.
 * @param medplum - The client.
 * @param item - The lab queue item.
 * @param results - The analytes and values (empty values are skipped).
 * @param conclusion - The lab's comment.
 * @param now - The release time.
 * @returns What was saved.
 */
export async function releaseLabResult(
  medplum: MedplumClient,
  item: QueueItem,
  results: readonly LabResultValue[],
  conclusion: string,
  now = new Date()
): Promise<ReleasedLabResult> {
  const filled = results.filter((r) => r.value.trim() !== '');
  if (filled.length === 0) {
    throw new Error('Enter at least one result');
  }
  const order = item.order as ServiceRequest | undefined;
  if (!order?.id) {
    throw new Error('This task has no laboratory order');
  }
  const specimenRef = getTaskSpecimenRef(item.task);
  const specimen = specimenRef ? await medplum.readReference<Specimen>(specimenRef).catch(() => undefined) : undefined;
  const performer = me(medplum);
  const context: LabResultContext = {
    order: { reference: `ServiceRequest/${order.id}` },
    subject: (order.subject ?? item.task.for) as Observation['subject'],
    encounter: order.encounter ?? item.task.encounter,
    specimen: specimenRef,
    performer,
    collectedAt: specimen?.collection?.collectedDateTime,
    now: now.toISOString(),
  };
  const observations: WithId<Observation>[] = [];
  for (const r of filled) {
    observations.push(await medplum.createResource<Observation>(buildLabObservation(r, context)));
  }
  const critical = filled.filter((r) => isCriticalFlag(flagLabResult(r)));
  const report = await medplum.createResource<DiagnosticReport>({
    resourceType: 'DiagnosticReport',
    status: 'final',
    category: [{ coding: [{ system: DiagnosticServiceSystem, code: 'LAB', display: 'Laboratory' }] }],
    code: order.code ?? { text: labTestName(item) },
    subject: context.subject,
    encounter: context.encounter,
    basedOn: [context.order],
    specimen: specimenRef ? [specimenRef] : undefined,
    effectiveDateTime: context.collectedAt ?? context.now,
    issued: context.now,
    performer: performer ? [performer as NonNullable<DiagnosticReport['performer']>[number]] : undefined,
    result: observations.map((o) => createReference(o)),
    conclusion: conclusion.trim() || (critical.length > 0 ? 'Critical result: clinician informed' : undefined),
  });
  const task = await medplum.updateResource<Task>({
    ...item.task,
    status: 'completed',
    businessStatus: { text: critical.length > 0 ? `${ResultReleasedStatus} (critical)` : ResultReleasedStatus },
    owner: item.task.owner ?? (performer as Task['owner']),
    lastModified: now.toISOString(),
    output: [...(item.task.output ?? []), { type: { text: 'Report' }, valueReference: createReference(report) }],
  });

  let alert: WithId<Communication> | undefined;
  const requester = order.requester ?? item.task.requester;
  if (critical.length > 0 && requester) {
    const values = critical
      .map((r) => `${r.analyte.name} ${r.value}${r.analyte.unit ? ` ${r.analyte.unit}` : ''}`)
      .join(', ');
    alert = await medplum.createResource<Communication>({
      resourceType: 'Communication',
      status: 'in-progress',
      priority: 'stat',
      category: [{ text: 'Critical laboratory result' }],
      subject: context.subject as Communication['subject'],
      encounter: context.encounter,
      about: [createReference(report)],
      sender: performer as Communication['sender'],
      recipient: [requester as NonNullable<Communication['recipient']>[number]],
      sent: now.toISOString(),
      topic: { text: `Critical result: ${labTestName(item)}` },
      payload: [{ contentString: `CRITICAL ${labTestName(item)}: ${values}. Please review the patient now.` }],
    });
  }
  return { report, observations, task, alert };
}

export interface LabReportPrint {
  readonly facility: string;
  readonly patient: string;
  readonly patientDetails?: string;
  readonly test: string;
  readonly accession?: string;
  readonly collectedAt?: string;
  readonly issuedAt: string;
  readonly observations: readonly Observation[];
  readonly conclusion?: string;
  readonly releasedBy?: string;
}

/**
 * The value of a lab Observation as text, e.g. "10.2 g/dL" or "Positive".
 * @param observation - The Observation.
 * @returns The value.
 */
export function labObservationValue(observation: Observation): string {
  if (observation.valueQuantity) {
    const q = observation.valueQuantity;
    return [q.value, q.unit].filter((v) => v !== undefined && v !== '').join(' ');
  }
  return observation.valueString ?? observation.valueCodeableConcept?.text ?? '';
}

function nairobiTime(iso: string | undefined): string {
  return iso
    ? new Date(iso).toLocaleString('en-KE', { timeZone: 'Africa/Nairobi', dateStyle: 'medium', timeStyle: 'short' })
    : '';
}

/**
 * The printable laboratory report.
 * @param print - The report details.
 * @returns A standalone HTML document.
 */
export function buildLabReportHtml(print: LabReportPrint): string {
  const rows = print.observations
    .map((o) => {
      const flag = o.interpretation?.[0]?.coding?.[0]?.code;
      const flagText = flag && flag !== 'N' ? (o.interpretation?.[0]?.text ?? flag) : '';
      return `<tr><td>${escapeHtml(o.code?.text ?? '')}</td><td class="v${flagText ? ' flag' : ''}">${escapeHtml(
        labObservationValue(o)
      )}</td><td>${escapeHtml(flagText)}</td><td>${escapeHtml(o.referenceRange?.[0]?.text ?? '')}</td></tr>`;
    })
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Laboratory report</title><style>
body{font-family:Arial,sans-serif;font-size:12px;margin:16px;color:#000}
h1{font-size:16px;margin:0}h2{font-size:14px;margin:12px 0 4px}
.meta{display:grid;grid-template-columns:1fr 1fr;gap:2px 16px;margin-top:8px}
table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border-bottom:1px solid #999;padding:4px;text-align:left}
.flag{font-weight:bold}.small{font-size:10px;color:#333;margin-top:16px}
</style></head><body>
<h1>${escapeHtml(print.facility)}</h1><div>Laboratory report</div>
<div class="meta"><div>Patient: <strong>${escapeHtml(print.patient)}</strong>${
    print.patientDetails ? ` (${escapeHtml(print.patientDetails)})` : ''
  }</div><div>Lab no.: ${escapeHtml(print.accession ?? '—')}</div>
<div>Collected: ${escapeHtml(nairobiTime(print.collectedAt))}</div><div>Reported: ${escapeHtml(nairobiTime(print.issuedAt))}</div></div>
<h2>${escapeHtml(print.test)}</h2>
<table><thead><tr><th>Test</th><th>Result</th><th>Flag</th><th>Reference range</th></tr></thead><tbody>${rows}</tbody></table>
${print.conclusion ? `<p><strong>Comment:</strong> ${escapeHtml(print.conclusion)}</p>` : ''}
<div class="small">Released by ${escapeHtml(print.releasedBy ?? '—')}. Reference ranges are for adults; interpret with the clinical picture.</div>
</body></html>`;
}
