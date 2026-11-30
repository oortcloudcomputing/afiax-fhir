// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Badge, Box, Button, Card, Group, Loader, SimpleGrid, Stack, Switch, Table, Text, Title } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { showNotification } from '@mantine/notifications';
import { calculateAge, formatHumanName, normalizeErrorString } from '@medplum/core';
import type { Patient } from '@medplum/fhirtypes';
import { Document, useMedplum } from '@medplum/react';
import { IconMaximize, IconRefresh } from '@tabler/icons-react';
import type { JSX } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { getKenyaStaffRole } from '../../components/kenya/kenyaRoleMenu';
import type { DepartmentOrders, TrackingRow, WaitLevel } from '../../utils/tracking';
import {
  formatMinutes,
  loadTrackingRows,
  patientInitials,
  StageTargetMinutes,
  summariseStages,
} from '../../utils/tracking';
import { getTriagePriority, VisitStages } from '../../utils/visits';

const RefreshMs = 30_000;
/** Roles that read the clinical record, so a row opens the visit chart. */
const ClinicalRoles = ['nurse', 'clinician', 'laboratory', 'department', 'pharmacy'];

const LevelColors: Record<WaitLevel, string | undefined> = { ok: undefined, warn: 'orange.8', over: 'red.8' };

/**
 * The tracking board (after Epic's track board): every patient in the building, their priority,
 * stage and time against target, who is seeing them and their orders by department. "Wall display"
 * shows initials only and larger text, for a screen at the nurses' station.
 * @returns The page.
 */
export function TrackingBoardPage(): JSX.Element {
  const medplum = useMedplum();
  const navigate = useNavigate();
  const role = getKenyaStaffRole(medplum.getUserConfiguration());
  const isPhone = useMediaQuery('(max-width: 48em)');
  const [rows, setRows] = useState<TrackingRow[]>();
  const [wall, setWall] = useState(false);
  const [updated, setUpdated] = useState<Date>();

  const load = useCallback(async (): Promise<void> => {
    setRows(await loadTrackingRows(medplum));
    setUpdated(new Date());
  }, [medplum]);

  useEffect(() => {
    load().catch((err) => showNotification({ color: 'red', message: normalizeErrorString(err), autoClose: false }));
    const timer = setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        load().catch(console.error);
      }
    }, RefreshMs);
    return () => clearInterval(timer);
  }, [load]);

  const open = (row: TrackingRow): void => {
    const id = row.patient?.id;
    if (!id || wall) {
      return;
    }
    const clinical = !role || ClinicalRoles.includes(role);
    navigate(clinical ? `/Patient/${id}/Encounter/${row.encounter.id}` : `/Patient/${id}`)?.catch(console.error);
  };

  if (!rows) {
    return (
      <Document>
        <Loader />
      </Document>
    );
  }
  const here = rows.filter((r) => r.stage.status !== 'planned');
  const summaries = summariseStages(rows, VisitStages.slice(1));
  const name = (p: Patient | undefined): string => (wall ? patientInitials(p) : fullName(p));
  const size = wall ? 'lg' : 'sm';

  return (
    <Box p="md">
      <Stack gap="md">
        <Group justify="space-between">
          <Group gap="sm">
            <Title order={2}>Tracking board</Title>
            <Badge size="lg" variant="light">
              {here.length} in the building
            </Badge>
          </Group>
          <Group gap="sm">
            {updated && (
              <Text size="xs" c="dimmed">
                Updated {updated.toLocaleTimeString('en-KE', { timeZone: 'Africa/Nairobi', timeStyle: 'short' })}
              </Text>
            )}
            <Switch label="Wall display" checked={wall} onChange={(e) => setWall(e.currentTarget.checked)} />
            {wall && (
              <Button
                variant="default"
                leftSection={<IconMaximize size={16} />}
                onClick={() => document.documentElement.requestFullscreen?.().catch(console.error)}
              >
                Full screen
              </Button>
            )}
            <Button
              variant="subtle"
              leftSection={<IconRefresh size={16} />}
              onClick={() => load().catch(console.error)}
            >
              Refresh
            </Button>
          </Group>
        </Group>

        <SimpleGrid cols={{ base: 1, sm: 3 }}>
          {summaries.map((s) => (
            <Card key={s.stage.status} withBorder padding="sm">
              <Group justify="space-between">
                <Text fw={600}>{s.stage.label}</Text>
                <Badge color={s.stage.color} size="lg">
                  {s.count}
                </Badge>
              </Group>
              <Text size="sm" c={s.over > 0 ? 'red.8' : 'dimmed'}>
                {s.count === 0
                  ? 'Nobody waiting'
                  : `Longest ${formatMinutes(s.longestMinutes)} · target ${StageTargetMinutes[s.stage.status]}m${
                      s.over > 0 ? ` · ${s.over} past target` : ''
                    }`}
              </Text>
            </Card>
          ))}
        </SimpleGrid>

        {rows.length === 0 && <Text c="dimmed">No patients in the building.</Text>}

        {isPhone && !wall ? (
          <Stack gap="sm">
            {rows.map((row) => (
              <Card
                key={row.encounter.id}
                withBorder
                padding="sm"
                onClick={() => open(row)}
                style={priorityBorder(row)}
              >
                <Group justify="space-between" wrap="nowrap">
                  <Stack gap={2}>
                    <Text fw={600}>{name(row.patient)}</Text>
                    <Text size="sm" c="dimmed">
                      {ageSex(row.patient)}
                      {reason(row) ? ` · ${reason(row)}` : ''}
                    </Text>
                    <OrderChips orders={row.orders} size="sm" />
                  </Stack>
                  <Stack gap={4} align="flex-end">
                    <Badge color={row.stage.color}>{row.stage.label}</Badge>
                    <Text size="sm" fw={600} c={LevelColors[row.level]}>
                      {formatMinutes(row.stageMinutes)}
                    </Text>
                  </Stack>
                </Group>
              </Card>
            ))}
          </Stack>
        ) : (
          rows.length > 0 && (
            <Table verticalSpacing={wall ? 'md' : 'sm'} highlightOnHover={!wall} fz={size} data-testid="tracking-board">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th w={8} p={0} />
                  <Table.Th>Patient</Table.Th>
                  <Table.Th>Reason</Table.Th>
                  <Table.Th>Stage</Table.Th>
                  <Table.Th>At stage</Table.Th>
                  <Table.Th>Total</Table.Th>
                  <Table.Th>Clinician</Table.Th>
                  <Table.Th>Orders</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {rows.map((row) => {
                  const priority = getTriagePriority(row.encounter);
                  return (
                    <Table.Tr
                      key={row.encounter.id}
                      style={{ cursor: wall ? undefined : 'pointer' }}
                      onClick={() => open(row)}
                    >
                      <Table.Td p={0}>
                        <Box
                          w={8}
                          h={wall ? 56 : 44}
                          bg={priority ? `${priority.color}.6` : 'gray.3'}
                          title={priority?.label ?? 'Not triaged'}
                        />
                      </Table.Td>
                      <Table.Td>
                        <Text fw={600} fz={size}>
                          {name(row.patient)}
                        </Text>
                        <Text c="dimmed" fz="xs">
                          {ageSex(row.patient)}
                          {priority ? ` · ${priority.label}` : ''}
                        </Text>
                      </Table.Td>
                      <Table.Td>{reason(row)}</Table.Td>
                      <Table.Td>
                        <Badge color={row.stage.color} size={wall ? 'lg' : 'md'}>
                          {row.stage.label}
                        </Badge>
                      </Table.Td>
                      <Table.Td>
                        <Text fw={600} fz={size} c={LevelColors[row.level]}>
                          {row.stage.status === 'planned' ? '—' : formatMinutes(row.stageMinutes)}
                        </Text>
                      </Table.Td>
                      <Table.Td>{row.totalMinutes ? formatMinutes(row.totalMinutes) : '—'}</Table.Td>
                      <Table.Td>{row.clinician ?? '—'}</Table.Td>
                      <Table.Td>
                        <OrderChips orders={row.orders} size={wall ? 'lg' : 'md'} />
                      </Table.Td>
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>
          )
        )}
        <Text size="xs" c="dimmed">
          Time at stage turns amber past target and red past twice the target. Orders: grey queued, blue being done,
          green all done.
        </Text>
      </Stack>
    </Box>
  );
}

function OrderChips(props: { readonly orders: DepartmentOrders[]; readonly size: string }): JSX.Element | null {
  if (props.orders.length === 0) {
    return null;
  }
  return (
    <Group gap={4}>
      {props.orders.map((o) => (
        <Badge key={o.code} size={props.size} variant="light" color={orderColor(o)}>
          {o.label} {o.done}/{o.total}
        </Badge>
      ))}
    </Group>
  );
}

function orderColor(o: DepartmentOrders): string {
  if (o.done === o.total) {
    return 'green';
  }
  return o.started > 0 || o.done > 0 ? 'blue' : 'gray';
}

function priorityBorder(row: TrackingRow): { borderLeft: string } | undefined {
  const priority = getTriagePriority(row.encounter);
  return priority ? { borderLeft: `6px solid var(--mantine-color-${priority.color}-6)` } : undefined;
}

function fullName(patient: Patient | undefined): string {
  const name = patient?.name?.[0];
  return name ? formatHumanName(name) : 'Unknown patient';
}

function reason(row: TrackingRow): string {
  return (
    row.encounter.reasonCode?.[0]?.text ??
    row.encounter.type?.[0]?.text ??
    row.encounter.type?.[0]?.coding?.[0]?.display ??
    ''
  );
}

function ageSex(patient: Patient | undefined): string {
  if (!patient) {
    return '';
  }
  let age: string | undefined;
  if (patient.birthDate) {
    const { years, months } = calculateAge(patient.birthDate);
    age = years >= 2 ? `${years} y` : `${months} mo`;
  }
  return [age, patient.gender].filter(Boolean).join(' · ');
}
