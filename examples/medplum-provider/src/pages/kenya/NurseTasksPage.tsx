// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import {
  Badge,
  Button,
  Card,
  Group,
  Loader,
  Modal,
  SegmentedControl,
  Stack,
  Text,
  Textarea,
  Title,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { showNotification } from '@mantine/notifications';
import { formatHumanName, normalizeErrorString } from '@medplum/core';
import { formatKenyaAge } from '@medplum/kenya-react';
import { Document, useMedplum } from '@medplum/react';
import { IconActivity, IconCheck, IconPill, IconRefresh, IconStethoscope } from '@tabler/icons-react';
import type { JSX } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import type { NurseTask, NurseTaskKind } from '../../utils/nurseTasks';
import { completeNurseRequest, formatDue, loadNurseTasks, recordNurseDose } from '../../utils/nurseTasks';
import { getTriagePriority } from '../../utils/visits';

const RefreshMs = 30_000;

const KindLabels: Record<NurseTaskKind, string> = {
  triage: 'Triage',
  vitals: 'Vitals',
  medicine: 'Medicines',
  request: 'Requests',
};

type Filter = 'all' | NurseTaskKind;

/**
 * The nurse task list (after Oracle Health's task list): everything the patients in the building
 * need from nursing, overdue first. Triage and repeat vitals open the patient's chart with the right
 * panel; doses and clinician requests are recorded from the list.
 * @returns The page.
 */
export function NurseTasksPage(): JSX.Element {
  const medplum = useMedplum();
  const navigate = useNavigate();
  const isPhone = useMediaQuery('(max-width: 48em)');
  const [tasks, setTasks] = useState<NurseTask[]>();
  const [filter, setFilter] = useState<Filter>('all');
  const [dose, setDose] = useState<{ task: NurseTask; given: boolean }>();
  const [busy, setBusy] = useState<string>();
  const [, setTick] = useState(0);

  const load = useCallback(async (): Promise<void> => {
    setTasks(await loadNurseTasks(medplum));
  }, [medplum]);

  useEffect(() => {
    load().catch((err) => showNotification({ color: 'red', message: normalizeErrorString(err), autoClose: false }));
    const timer = setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        load().catch(console.error);
      }
      setTick((t) => t + 1);
    }, RefreshMs);
    return () => clearInterval(timer);
  }, [load]);

  const openChart = (task: NurseTask, panel: 'triage' | 'vitals'): void => {
    if (task.patient?.id) {
      navigate(`/Patient/${task.patient.id}?${panel}=1`)?.catch(console.error);
    }
  };

  const done = (task: NurseTask): void => {
    if (!task.task) {
      return;
    }
    setBusy(task.key);
    completeNurseRequest(medplum, task.task)
      .then(load)
      .then(() => showNotification({ color: 'green', message: `Done: ${task.title}` }))
      .catch((err) => showNotification({ color: 'red', message: normalizeErrorString(err) }))
      .finally(() => setBusy(undefined));
  };

  if (!tasks) {
    return (
      <Document>
        <Loader />
      </Document>
    );
  }
  const count = (f: Filter): number => tasks.filter((t) => f === 'all' || t.kind === f).length;
  const shown = tasks.filter((t) => filter === 'all' || t.kind === filter);
  const overdue = tasks.filter((t) => formatDue(t).overdue).length;

  return (
    <Document>
      <Stack gap="md">
        <Group justify="space-between">
          <Group gap="sm">
            <Title order={2}>Nurse tasks</Title>
            {overdue > 0 && <Badge color="red">{overdue} overdue</Badge>}
          </Group>
          <Button variant="subtle" leftSection={<IconRefresh size={16} />} onClick={() => load().catch(console.error)}>
            Refresh
          </Button>
        </Group>
        <SegmentedControl
          fullWidth={isPhone}
          orientation={isPhone ? 'vertical' : 'horizontal'}
          value={filter}
          onChange={(v) => setFilter(v as Filter)}
          data={[
            { value: 'all', label: `All (${count('all')})` },
            ...(Object.keys(KindLabels) as NurseTaskKind[]).map((k) => ({
              value: k,
              label: `${KindLabels[k]} (${count(k)})`,
            })),
          ]}
        />
        {shown.length === 0 && (
          <Text c="dimmed">
            Nothing due. Tasks appear when patients check in, when an emergency or priority patient needs vitals again,
            when a clinician prescribes a dose for the clinic or sends you a request.
          </Text>
        )}
        {shown.map((task) => (
          <NurseTaskCard
            key={task.key}
            task={task}
            busy={busy === task.key}
            onTriage={() => openChart(task, 'triage')}
            onVitals={() => openChart(task, 'vitals')}
            onDose={(given) => setDose({ task, given })}
            onDone={() => done(task)}
          />
        ))}
      </Stack>
      <DoseModal
        dose={dose}
        onClose={() => setDose(undefined)}
        onSaved={() => {
          setDose(undefined);
          load().catch(console.error);
        }}
      />
    </Document>
  );
}

function kindIcon(kind: NurseTaskKind): JSX.Element {
  switch (kind) {
    case 'medicine':
      return <IconPill size={18} />;
    case 'vitals':
      return <IconActivity size={18} />;
    case 'triage':
      return <IconStethoscope size={18} />;
    default:
      return <IconCheck size={18} />;
  }
}

function NurseTaskCard(props: {
  readonly task: NurseTask;
  readonly busy: boolean;
  readonly onTriage: () => void;
  readonly onVitals: () => void;
  readonly onDose: (given: boolean) => void;
  readonly onDone: () => void;
}): JSX.Element {
  const { task, busy, onTriage, onVitals, onDose, onDone } = props;
  const due = formatDue(task);
  const priority = getTriagePriority(task.encounter);
  const name = task.patient?.name?.[0] ? formatHumanName(task.patient.name[0]) : 'Unknown patient';
  return (
    <Card
      withBorder
      padding="md"
      data-testid="nurse-task"
      style={due.overdue ? { borderColor: 'var(--mantine-color-red-5)' } : undefined}
    >
      <Group justify="space-between" wrap="wrap" gap="sm">
        <Stack gap={2}>
          <Group gap="xs">
            {kindIcon(task.kind)}
            <Text fw={600}>{task.title}</Text>
            {priority && priority.code !== 'R' && (
              <Badge color={priority.color} c={priority.color === 'yellow' ? 'dark' : undefined}>
                {priority.label}
              </Badge>
            )}
          </Group>
          <Text size="sm">
            {name}
            {task.patient?.birthDate ? ` · ${formatKenyaAge(task.patient.birthDate)} ${task.patient.gender ?? ''}` : ''}
          </Text>
          {task.detail && (
            <Text size="sm" c="dimmed">
              {task.detail}
            </Text>
          )}
          <Text size="xs" c={due.overdue ? 'red' : 'dimmed'} fw={due.overdue ? 600 : undefined}>
            {due.text}
          </Text>
        </Stack>
        <Group gap="xs">
          {task.kind === 'triage' && (
            <Button size="md" onClick={onTriage}>
              Triage
            </Button>
          )}
          {task.kind === 'vitals' && (
            <Button size="md" onClick={onVitals}>
              Record vitals
            </Button>
          )}
          {task.kind === 'medicine' && (
            <>
              <Button size="md" variant="default" onClick={() => onDose(false)}>
                Not given
              </Button>
              <Button size="md" onClick={() => onDose(true)}>
                Given
              </Button>
            </>
          )}
          {task.kind === 'request' && (
            <Button size="md" loading={busy} leftSection={<IconCheck size={16} />} onClick={onDone}>
              Done
            </Button>
          )}
        </Group>
      </Group>
    </Card>
  );
}

function doseTitle(dose: { task: NurseTask; given: boolean } | undefined): string {
  if (!dose) {
    return '';
  }
  return dose.given ? `Given: ${dose.task.title.replace(/^Give /, '')}` : 'Dose not given';
}

function DoseModal(props: {
  readonly dose: { task: NurseTask; given: boolean } | undefined;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}): JSX.Element {
  const { dose, onClose, onSaved } = props;
  const medplum = useMedplum();
  const phone = useMediaQuery('(max-width: 600px)');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => setNote(''), [dose]);

  const save = (): void => {
    if (!dose) {
      return;
    }
    setSaving(true);
    recordNurseDose(medplum, dose.task, dose.given, note)
      .then(() => {
        showNotification({ color: 'green', message: dose.given ? 'Dose recorded as given' : 'Recorded as not given' });
        onSaved();
      })
      .catch((err) => showNotification({ color: 'red', message: normalizeErrorString(err) }))
      .finally(() => setSaving(false));
  };

  return (
    <Modal opened={!!dose} onClose={onClose} fullScreen={phone} title={doseTitle(dose)}>
      {dose && (
        <Stack gap="md">
          {dose.task.detail && <Text size="sm">{dose.task.detail}</Text>}
          <Textarea
            label={dose.given ? 'Note (optional)' : 'Why was it not given?'}
            required={!dose.given}
            autosize
            minRows={2}
            value={note}
            onChange={(e) => setNote(e.currentTarget.value)}
          />
          <Button size="md" loading={saving} disabled={!dose.given && !note.trim()} onClick={save}>
            {dose.given ? 'Record dose given' : 'Record not given'}
          </Button>
        </Stack>
      )}
    </Modal>
  );
}
