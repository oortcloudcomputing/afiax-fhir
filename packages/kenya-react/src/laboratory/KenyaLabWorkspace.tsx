// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import {
  Badge,
  Button,
  Card,
  Drawer,
  Group,
  Loader,
  Modal,
  NativeSelect,
  SegmentedControl,
  Stack,
  Table,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { showNotification } from '@mantine/notifications';
import type { MedplumClient } from '@medplum/core';
import { normalizeErrorString } from '@medplum/core';
import type { DiagnosticReport, Encounter, Observation, Organization, Patient, Specimen } from '@medplum/fhirtypes';
import { useMedplum } from '@medplum/react';
import { IconDroplet, IconFlask, IconPrinter, IconRefresh } from '@tabler/icons-react';
import type { JSX } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { nairobiDayStart } from '../billing/kenya-cashier';
import { formatKenyaAge } from '../common/age';
import { printHtml } from '../pharmacy/dispense-label';
import type { QueueItem } from '../queues/queue-items';
import { acceptQueueTask, loadQueueItems, queuePatientName } from '../queues/queue-items';
import type { LabResultValue, LabStage, SpecimenType } from './kenya-lab';
import {
  buildLabReportHtml,
  collectSpecimen,
  compareLabItems,
  flagLabResult,
  formatRange,
  getLabStage,
  getLabTemplate,
  getTaskSpecimenRef,
  isCriticalFlag,
  LabFlagLabels,
  labTestName,
  releaseLabResult,
  SpecimenTypes,
} from './kenya-lab';

const RefreshMs = 30_000;

type Filter = LabStage;

async function loadLabWorklist(medplum: MedplumClient): Promise<QueueItem[]> {
  const [open, done] = await Promise.all([
    loadQueueItems(medplum, 'laboratory'),
    loadQueueItems(medplum, 'laboratory', { status: 'completed', since: nairobiDayStart() }),
  ]);
  return [...open, ...done].sort(compareLabItems);
}

/**
 * The laboratory workspace (lab staff land here): today's lab orders as To collect → Awaiting
 * result → Done today. Collect specimen records the specimen and gives it a lab number; Enter result
 * opens the result form beside the list, flags values against reference ranges, and releases the
 * report to the ordering clinician's inbox (an urgent message as well when a value is critical).
 * @returns The workspace.
 */
export function KenyaLabWorkspace(): JSX.Element {
  const medplum = useMedplum();
  const [items, setItems] = useState<QueueItem[]>();
  const [filter, setFilter] = useState<Filter>('to-collect');
  const [collecting, setCollecting] = useState<QueueItem>();
  const [resulting, setResulting] = useState<QueueItem>();

  const load = useCallback(() => {
    loadLabWorklist(medplum)
      .then(setItems)
      .catch((err) => showNotification({ color: 'red', message: normalizeErrorString(err), autoClose: false }));
  }, [medplum]);
  useEffect(load, [load]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        load();
      }
    }, RefreshMs);
    return () => clearInterval(timer);
  }, [load]);

  if (!items) {
    return <Loader />;
  }
  const count = (stage: LabStage): number => items.filter((i) => getLabStage(i.task) === stage).length;
  const shown = items.filter((i) => getLabStage(i.task) === filter);

  return (
    <Stack gap="md" data-testid="kenya-lab-workspace">
      <Group justify="space-between">
        <SegmentedControl
          value={filter}
          onChange={(v) => setFilter(v as Filter)}
          data={[
            { value: 'to-collect', label: `To collect (${count('to-collect')})` },
            { value: 'awaiting-result', label: `Awaiting result (${count('awaiting-result')})` },
            { value: 'done', label: `Done today (${count('done')})` },
          ]}
        />
        <Button variant="subtle" leftSection={<IconRefresh size={16} />} onClick={load}>
          Refresh
        </Button>
      </Group>
      {shown.length === 0 && <Text c="dimmed">{emptyText(filter)}</Text>}
      {shown.map((item) => (
        <LabOrderCard
          key={item.task.id}
          item={item}
          onCollect={() => setCollecting(item)}
          onResult={() => setResulting(item)}
        />
      ))}
      <CollectSpecimenModal
        item={collecting}
        onClose={() => setCollecting(undefined)}
        onCollected={(item) => {
          setCollecting(undefined);
          setFilter('awaiting-result');
          load();
          showNotification({ color: 'green', message: `Specimen collected: ${labTestName(item)}` });
        }}
      />
      <LabResultDrawer
        item={resulting}
        onClose={() => setResulting(undefined)}
        onReleased={() => {
          setResulting(undefined);
          load();
        }}
      />
    </Stack>
  );
}

function emptyText(filter: Filter): string {
  if (filter === 'to-collect') {
    return 'No lab orders waiting. Orders appear here as soon as a clinician places them.';
  }
  if (filter === 'awaiting-result') {
    return 'No specimens waiting for a result.';
  }
  return 'No results released today yet.';
}

function priorityColor(priority: string | undefined): string {
  if (priority === 'stat') {
    return 'red';
  }
  return priority === 'urgent' || priority === 'asap' ? 'orange' : 'gray';
}

function waitingSince(iso: string | undefined): string {
  if (!iso) {
    return '';
  }
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

function LabOrderCard(props: {
  readonly item: QueueItem;
  readonly onCollect: () => void;
  readonly onResult: () => void;
}): JSX.Element {
  const { item, onCollect, onResult } = props;
  const medplum = useMedplum();
  const stage = getLabStage(item.task);
  const patient = item.patient;
  const critical = item.task.businessStatus?.text?.includes('critical');
  return (
    <Card withBorder padding="md" data-testid="lab-order">
      <Group justify="space-between" wrap="wrap" gap="sm">
        <Stack gap={2}>
          <Group gap="xs">
            <Text fw={600}>{patient ? queuePatientName(patient) : 'Unknown patient'}</Text>
            {patient?.birthDate && (
              <Text size="sm" c="dimmed">
                {formatKenyaAge(patient.birthDate)} {patient.gender}
              </Text>
            )}
          </Group>
          <Group gap="xs">
            <Text size="sm" fw={500}>
              {labTestName(item)}
            </Text>
            {item.task.priority && item.task.priority !== 'routine' && (
              <Badge color={priorityColor(item.task.priority)}>{item.task.priority}</Badge>
            )}
            {critical && <Badge color="red">Critical</Badge>}
          </Group>
          <Text size="xs" c="dimmed">
            {stage === 'done'
              ? (item.task.businessStatus?.text ?? 'Completed')
              : `Waiting ${waitingSince(stage === 'to-collect' ? item.task.authoredOn : (item.task.lastModified ?? item.task.meta?.lastUpdated))}`}
            {item.order?.note?.[0]?.text ? ` · ${item.order.note[0].text}` : ''}
          </Text>
        </Stack>
        {stage === 'to-collect' && (
          <Button size="md" leftSection={<IconDroplet size={18} />} onClick={onCollect}>
            Collect specimen
          </Button>
        )}
        {stage === 'awaiting-result' && (
          <Button size="md" leftSection={<IconFlask size={18} />} onClick={onResult}>
            Enter result
          </Button>
        )}
        {stage === 'done' && (
          <Button
            size="md"
            variant="light"
            leftSection={<IconPrinter size={18} />}
            onClick={() =>
              printLabReport(medplum, item).catch((err) =>
                showNotification({ color: 'red', message: normalizeErrorString(err) })
              )
            }
          >
            Print report
          </Button>
        )}
      </Group>
    </Card>
  );
}

function CollectSpecimenModal(props: {
  readonly item: QueueItem | undefined;
  readonly onClose: () => void;
  readonly onCollected: (item: QueueItem) => void;
}): JSX.Element {
  const { item, onClose, onCollected } = props;
  const medplum = useMedplum();
  const phone = useMediaQuery('(max-width: 600px)');
  const [type, setType] = useState<SpecimenType>('Blood');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (item) {
      setType(getLabTemplate(labTestName(item)).specimen);
    }
  }, [item]);

  async function save(): Promise<void> {
    if (!item) {
      return;
    }
    setSaving(true);
    try {
      const accepted =
        item.task.status === 'requested' ? { ...item, task: await acceptQueueTask(medplum, item.task) } : item;
      await collectSpecimen(medplum, accepted, type);
      onCollected(item);
    } catch (err) {
      showNotification({ color: 'red', message: normalizeErrorString(err), autoClose: false });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal opened={!!item} onClose={onClose} title="Collect specimen" fullScreen={phone}>
      {item && (
        <Stack gap="md">
          <Text size="sm">
            {item.patient ? queuePatientName(item.patient) : 'Patient'}: <strong>{labTestName(item)}</strong>
          </Text>
          <NativeSelect
            label="Specimen"
            data={[...SpecimenTypes]}
            value={type}
            onChange={(e) => setType(e.currentTarget.value as SpecimenType)}
          />
          <Text size="xs" c="dimmed">
            Saving gives the specimen a lab number (write it on the tube) and records you as the collector, now.
          </Text>
          <Button size="md" loading={saving} onClick={() => save().catch(console.error)}>
            Specimen collected
          </Button>
        </Stack>
      )}
    </Modal>
  );
}

function LabResultDrawer(props: {
  readonly item: QueueItem | undefined;
  readonly onClose: () => void;
  readonly onReleased: () => void;
}): JSX.Element {
  const { item, onClose, onReleased } = props;
  const phone = useMediaQuery('(max-width: 600px)');
  return (
    <Drawer
      opened={!!item}
      onClose={onClose}
      position="right"
      size={phone ? '100%' : 'lg'}
      title={item ? `${labTestName(item)}: ${item.patient ? queuePatientName(item.patient) : ''}` : ''}
    >
      {item && <LabResultForm key={item.task.id} item={item} onReleased={onReleased} />}
    </Drawer>
  );
}

function LabResultForm(props: { readonly item: QueueItem; readonly onReleased: () => void }): JSX.Element {
  const { item, onReleased } = props;
  const medplum = useMedplum();
  const template = getLabTemplate(labTestName(item));
  const [values, setValues] = useState<string[]>(template.analytes.map(() => ''));
  const [conclusion, setConclusion] = useState('');
  const [specimen, setSpecimen] = useState<Specimen>();
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const ref = getTaskSpecimenRef(item.task);
    if (ref) {
      medplum.readReference(ref).then(setSpecimen).catch(console.error);
    }
  }, [medplum, item]);

  const results: LabResultValue[] = template.analytes.map((analyte, i) => ({ analyte, value: values[i] }));
  const critical = results.filter((r) => isCriticalFlag(flagLabResult(r)));

  async function release(): Promise<void> {
    setSaving(true);
    try {
      const released = await releaseLabResult(medplum, item, results, conclusion);
      showNotification({
        color: released.alert ? 'red' : 'green',
        message: released.alert
          ? 'Result released. Critical value: the clinician has an urgent message. Phone them as well.'
          : 'Result released to the clinician',
        autoClose: released.alert ? false : undefined,
      });
      onReleased();
    } catch (err) {
      showNotification({ color: 'red', message: normalizeErrorString(err), autoClose: false });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Stack gap="md">
      {specimen && (
        <Text size="sm" c="dimmed">
          Lab no. {specimen.accessionIdentifier?.value} · {specimen.type?.text}
        </Text>
      )}
      <Table verticalSpacing="xs">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Test</Table.Th>
            <Table.Th>Result</Table.Th>
            <Table.Th>Flag</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {results.map((r, i) => {
            const flag = flagLabResult(r);
            const set = (value: string): void => setValues((v) => v.map((x, j) => (j === i ? value : x)));
            return (
              <Table.Tr key={r.analyte.name}>
                <Table.Td>
                  <Text size="sm">{r.analyte.name}</Text>
                  <Text size="xs" c="dimmed">
                    {formatRange(r.analyte) || r.analyte.unit}
                  </Text>
                </Table.Td>
                <Table.Td>
                  {r.analyte.options ? (
                    <NativeSelect
                      aria-label={r.analyte.name}
                      data={['', ...r.analyte.options]}
                      value={r.value}
                      onChange={(e) => set(e.currentTarget.value)}
                    />
                  ) : (
                    <TextInput
                      aria-label={r.analyte.name}
                      inputMode={r.analyte.unit || r.analyte.low !== undefined ? 'decimal' : 'text'}
                      value={r.value}
                      onChange={(e) => set(e.currentTarget.value)}
                    />
                  )}
                </Table.Td>
                <Table.Td>
                  {flag && flag !== 'N' && (
                    <Badge
                      color={isCriticalFlag(flag) ? 'red' : 'orange'}
                      variant={isCriticalFlag(flag) ? 'filled' : 'light'}
                    >
                      {LabFlagLabels[flag]}
                    </Badge>
                  )}
                </Table.Td>
              </Table.Tr>
            );
          })}
        </Table.Tbody>
      </Table>
      <Textarea
        label="Comment"
        autosize
        minRows={2}
        value={conclusion}
        onChange={(e) => setConclusion(e.currentTarget.value)}
      />
      {critical.length > 0 && (
        <Text size="sm" c="red" fw={600}>
          Critical value. Releasing sends the ordering clinician an urgent message; phone them too.
        </Text>
      )}
      <Button
        size="md"
        color={critical.length > 0 ? 'red' : undefined}
        loading={saving}
        disabled={results.every((r) => r.value.trim() === '')}
        onClick={() => release().catch(console.error)}
      >
        Release result
      </Button>
    </Stack>
  );
}

async function printLabReport(medplum: MedplumClient, item: QueueItem): Promise<void> {
  const reportRef = item.task.output?.find((o) =>
    o.valueReference?.reference?.startsWith('DiagnosticReport/')
  )?.valueReference;
  if (!reportRef) {
    throw new Error('No report found for this order');
  }
  const report = await medplum.readReference<DiagnosticReport>(reportRef as { reference: string });
  const [observations, specimen, encounter] = await Promise.all([
    Promise.all((report.result ?? []).map((r) => medplum.readReference<Observation>(r).catch(() => undefined))),
    report.specimen?.[0] ? medplum.readReference<Specimen>(report.specimen[0]).catch(() => undefined) : undefined,
    report.encounter ? medplum.readReference<Encounter>(report.encounter).catch(() => undefined) : undefined,
  ]);
  const facility = encounter?.serviceProvider
    ? await medplum.readReference<Organization>(encounter.serviceProvider).catch(() => undefined)
    : undefined;
  const patient: Patient | undefined = item.patient;
  printHtml(
    buildLabReportHtml({
      facility: facility?.name ?? 'Laboratory',
      patient: patient ? queuePatientName(patient) : 'Patient',
      patientDetails: patient?.birthDate
        ? `${formatKenyaAge(patient.birthDate)} ${patient.gender ?? ''}`.trim()
        : undefined,
      test: report.code?.text ?? labTestName(item),
      accession: specimen?.accessionIdentifier?.value,
      collectedAt: specimen?.collection?.collectedDateTime,
      issuedAt: report.issued ?? new Date().toISOString(),
      observations: observations.filter((o) => !!o) as Observation[],
      conclusion: report.conclusion,
      releasedBy: report.performer?.[0]?.display,
    })
  );
}
