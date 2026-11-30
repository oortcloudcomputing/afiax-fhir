// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Badge, Button, Card, Group, Loader, Stack, Tabs, Text, Title } from '@mantine/core';
import { showNotification } from '@mantine/notifications';
import { formatDateTime, formatHumanName, normalizeErrorString } from '@medplum/core';
import type { Patient } from '@medplum/fhirtypes';
import { Document, useMedplum } from '@medplum/react';
import { IconCheck } from '@tabler/icons-react';
import type { JSX, ReactNode } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import type { Inbox } from '../../utils/inbox';
import {
  completeInboxTask,
  getMessageText,
  InboxResultDays,
  loadInbox,
  markMessageRead,
  markResultReviewed,
} from '../../utils/inbox';

const RefreshMs = 60_000;

/**
 * The staff inbox (after Epic's In Basket): results of my orders to review, messages to me, and tasks
 * I own, each with one action that clears it. Tapping a patient opens their chart.
 * @returns The inbox page.
 */
export function InboxPage(): JSX.Element {
  const medplum = useMedplum();
  const navigate = useNavigate();
  const [inbox, setInbox] = useState<Inbox>();
  const [tab, setTab] = useState<string | null>('results');
  const [busy, setBusy] = useState<string>();

  const load = useCallback(async (): Promise<void> => {
    setInbox(await loadInbox(medplum));
  }, [medplum]);

  useEffect(() => {
    load().catch((err) => showNotification({ color: 'red', message: normalizeErrorString(err), autoClose: false }));
    const timer = setInterval(() => load().catch(() => undefined), RefreshMs);
    return () => clearInterval(timer);
  }, [load]);

  function act(id: string, action: () => Promise<unknown>, message: string): void {
    setBusy(id);
    action()
      .then(load)
      .then(() => showNotification({ message }))
      .catch((err) => showNotification({ color: 'red', message: normalizeErrorString(err), autoClose: false }))
      .finally(() => setBusy(undefined));
  }

  const openPatient = (patient: Patient | undefined): void => {
    if (patient?.id) {
      navigate(`/Patient/${patient.id}`)?.catch(console.error);
    }
  };

  if (!inbox) {
    return (
      <Document>
        <Loader />
      </Document>
    );
  }

  return (
    <Document>
      <Stack gap="md">
        <Title order={2}>Inbox</Title>
        <Tabs value={tab} onChange={setTab}>
          <Tabs.List grow>
            <InboxTab value="results" label="Results" count={inbox.results.length} />
            <InboxTab value="messages" label="Messages" count={inbox.messages.length} />
            <InboxTab value="tasks" label="Tasks" count={inbox.tasks.length} />
          </Tabs.List>

          <Tabs.Panel value="results" pt="md">
            <Stack gap="sm">
              {inbox.results.length === 0 && (
                <Empty>No new results from your orders in the last {InboxResultDays} days.</Empty>
              )}
              {inbox.results.map(({ task, patient, reports }) => (
                <InboxCard
                  key={task.id}
                  patient={patient}
                  onPatient={() => openPatient(patient)}
                  title={task.description ?? 'Order'}
                  when={task.lastModified ?? task.meta?.lastUpdated}
                  urgent={task.priority === 'stat' || task.priority === 'urgent'}
                  action={
                    <Button
                      leftSection={<IconCheck size={16} />}
                      loading={busy === task.id}
                      onClick={() => act(task.id, () => markResultReviewed(medplum, task), 'Result marked as reviewed')}
                    >
                      Mark reviewed
                    </Button>
                  }
                >
                  <Text size="sm">{task.businessStatus?.text ?? 'Completed'}</Text>
                  {reports.map((r) => (
                    <Text key={r.id} size="sm" c="dimmed">
                      {r.code?.text ?? r.code?.coding?.[0]?.display ?? 'Report'}
                      {r.conclusion ? `: ${r.conclusion}` : ''}
                    </Text>
                  ))}
                </InboxCard>
              ))}
            </Stack>
          </Tabs.Panel>

          <Tabs.Panel value="messages" pt="md">
            <Stack gap="sm">
              {inbox.messages.length === 0 && <Empty>No unread messages.</Empty>}
              {inbox.messages.map(({ communication, patient }) => (
                <InboxCard
                  key={communication.id}
                  patient={patient}
                  onPatient={() => openPatient(patient)}
                  title={communication.sender?.display ?? communication.topic?.text ?? 'Message'}
                  when={communication.sent ?? communication.meta?.lastUpdated}
                  urgent={communication.priority === 'stat' || communication.priority === 'urgent'}
                  action={
                    <Button
                      variant="light"
                      leftSection={<IconCheck size={16} />}
                      loading={busy === communication.id}
                      onClick={() =>
                        act(communication.id, () => markMessageRead(medplum, communication), 'Message marked as read')
                      }
                    >
                      Mark read
                    </Button>
                  }
                >
                  <Text size="sm" style={{ whiteSpace: 'pre-wrap' }}>
                    {getMessageText(communication)}
                  </Text>
                </InboxCard>
              ))}
            </Stack>
          </Tabs.Panel>

          <Tabs.Panel value="tasks" pt="md">
            <Stack gap="sm">
              {inbox.tasks.length === 0 && <Empty>No open tasks assigned to you.</Empty>}
              {inbox.tasks.map(({ task, patient }) => (
                <InboxCard
                  key={task.id}
                  patient={patient}
                  onPatient={() => openPatient(patient)}
                  title={task.description ?? task.code?.text ?? task.code?.coding?.[0]?.display ?? 'Task'}
                  when={task.restriction?.period?.end ?? task.authoredOn}
                  urgent={task.priority === 'stat' || task.priority === 'urgent'}
                  action={
                    <Button
                      variant="light"
                      leftSection={<IconCheck size={16} />}
                      loading={busy === task.id}
                      onClick={() => act(task.id, () => completeInboxTask(medplum, task), 'Task done')}
                    >
                      Done
                    </Button>
                  }
                >
                  {task.note?.[0]?.text && <Text size="sm">{task.note[0].text}</Text>}
                </InboxCard>
              ))}
            </Stack>
          </Tabs.Panel>
        </Tabs>
      </Stack>
    </Document>
  );
}

function InboxTab(props: { readonly value: string; readonly label: string; readonly count: number }): JSX.Element {
  return (
    <Tabs.Tab
      value={props.value}
      rightSection={
        props.count > 0 ? (
          <Badge size="sm" circle={props.count < 10}>
            {props.count}
          </Badge>
        ) : undefined
      }
    >
      {props.label}
    </Tabs.Tab>
  );
}

function Empty(props: { readonly children: ReactNode }): JSX.Element {
  return (
    <Text c="dimmed" ta="center" py="xl">
      {props.children}
    </Text>
  );
}

interface InboxCardProps {
  readonly patient?: Patient;
  readonly onPatient: () => void;
  readonly title: string;
  readonly when?: string;
  readonly urgent?: boolean;
  readonly action: ReactNode;
  readonly children?: ReactNode;
}

function InboxCard(props: InboxCardProps): JSX.Element {
  const name = props.patient?.name?.[0] ? formatHumanName(props.patient.name[0]) : undefined;
  return (
    <Card withBorder padding="md" radius="md">
      <Stack gap={6}>
        <Group justify="space-between" gap="xs" wrap="nowrap">
          <Group gap="xs">
            <Text fw={600}>{props.title}</Text>
            {props.urgent && (
              <Badge color="red" variant="light">
                Urgent
              </Badge>
            )}
          </Group>
          {props.when && (
            <Text size="xs" c="dimmed">
              {formatDateTime(props.when)}
            </Text>
          )}
        </Group>
        {name && (
          <Text size="sm">
            <Button variant="transparent" p={0} h="auto" onClick={props.onPatient}>
              {name}
            </Button>
          </Text>
        )}
        {props.children}
        <Group justify="flex-end">{props.action}</Group>
      </Stack>
    </Card>
  );
}
