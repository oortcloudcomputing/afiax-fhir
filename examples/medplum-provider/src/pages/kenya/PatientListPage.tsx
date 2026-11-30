// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import {
  Avatar,
  Badge,
  Button,
  Card,
  Group,
  Indicator,
  Loader,
  SegmentedControl,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core';
import { useDebouncedValue, useMediaQuery } from '@mantine/hooks';
import { showNotification } from '@mantine/notifications';
import {
  AccessPolicyInteraction,
  accessPolicySupportsInteraction,
  formatHumanName,
  normalizeErrorString,
} from '@medplum/core';
import type { Patient } from '@medplum/fhirtypes';
import { formatKenyaAge } from '@medplum/kenya-react';
import { Document, useMedplum } from '@medplum/react';
import { IconAlertTriangle, IconBell, IconSearch, IconUserPlus } from '@tabler/icons-react';
import type { JSX } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { canSearch } from '../../utils/clinicalAccess';
import { bannerIdentifiers } from '../../utils/kenyaChart';
import type { PatientListRow } from '../../utils/patientList';
import { loadPatientList } from '../../utils/patientList';
import { formatWaitingTime, getTriagePriority, getVisitStage } from '../../utils/visits';

const PageSize = 25;

/**
 * The patient list: photo, identifiers, where each patient is in today's visit, safety alerts and
 * what is new for me about them. Search by name, ID number, phone or emergency number.
 * @returns The page.
 */
export function PatientListPage(): JSX.Element {
  const medplum = useMedplum();
  const navigate = useNavigate();
  const isPhone = useMediaQuery('(max-width: 48em)');
  const [text, setText] = useState('');
  const [search] = useDebouncedValue(text, 350);
  const [scope, setScope] = useState<'facility' | 'all'>('all');
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<{ rows: PatientListRow[]; more: boolean }>();
  const clinical = canSearch(medplum, 'AllergyIntolerance');
  const policy = medplum.getAccessPolicy();
  const canRegister = !policy || accessPolicySupportsInteraction(policy, AccessPolicyInteraction.CREATE, 'Patient');

  const load = useCallback(() => {
    setData(undefined);
    loadPatientList(medplum, { text: search, inFacility: scope === 'facility', offset, count: PageSize })
      .then(setData)
      .catch((err) => showNotification({ color: 'red', message: normalizeErrorString(err), autoClose: false }));
  }, [medplum, search, scope, offset]);
  useEffect(load, [load]);

  const open = (row: PatientListRow): void => {
    navigate(`/Patient/${row.patient.id}`)?.catch(console.error);
  };

  return (
    <Document>
      <Stack gap="md">
        <Group justify="space-between">
          <Title order={2}>Patients</Title>
          {canRegister && (
            <Button
              leftSection={<IconUserPlus size={16} />}
              onClick={() => navigate('/onboarding')?.catch(console.error)}
            >
              New patient
            </Button>
          )}
        </Group>
        <Group gap="sm" wrap="wrap">
          <TextInput
            style={{ flex: 1, minWidth: 240 }}
            leftSection={<IconSearch size={16} />}
            placeholder="Name, ID number, phone or EMG number"
            value={text}
            onChange={(e) => {
              setText(e.currentTarget.value);
              setOffset(0);
            }}
            aria-label="Search patients"
          />
          <SegmentedControl
            value={scope}
            onChange={(v) => {
              setScope(v as 'facility' | 'all');
              setOffset(0);
            }}
            data={[
              { value: 'all', label: 'All patients' },
              { value: 'facility', label: 'In the facility now' },
            ]}
          />
        </Group>

        {!data && <Loader />}
        {data?.rows.length === 0 && (
          <Text c="dimmed">{search ? 'No patient matches that search.' : 'No patients here yet.'}</Text>
        )}

        {data && data.rows.length > 0 && isPhone && (
          <Stack gap="sm">
            {data.rows.map((row) => (
              <Card key={row.patient.id} withBorder padding="sm" onClick={() => open(row)} data-testid="patient-row">
                <Group wrap="nowrap" align="flex-start">
                  <PatientPhoto row={row} />
                  <Stack gap={4} style={{ flex: 1 }}>
                    <Text fw={600}>{patientName(row.patient)}</Text>
                    <Text size="sm" c="dimmed">
                      {details(row.patient)}
                    </Text>
                    <VisitStatus row={row} />
                    <AlertBadges row={row} clinical={clinical} />
                  </Stack>
                </Group>
              </Card>
            ))}
          </Stack>
        )}

        {data && data.rows.length > 0 && !isPhone && (
          <Table highlightOnHover verticalSpacing="sm" data-testid="patient-table">
            <Table.Thead>
              <Table.Tr>
                <Table.Th w={64} />
                <Table.Th>Patient</Table.Th>
                <Table.Th>IDs and phone</Table.Th>
                <Table.Th>Today</Table.Th>
                <Table.Th>Alerts</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {data.rows.map((row) => (
                <Table.Tr
                  key={row.patient.id}
                  style={{ cursor: 'pointer' }}
                  onClick={() => open(row)}
                  data-testid="patient-row"
                >
                  <Table.Td>
                    <PatientPhoto row={row} />
                  </Table.Td>
                  <Table.Td>
                    <Text fw={600}>{patientName(row.patient)}</Text>
                    <Text size="sm" c="dimmed">
                      {details(row.patient)}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    {bannerIdentifiers(row.patient).map((i) => (
                      <Text key={i.label} size="sm">
                        <Text span c="dimmed" size="xs">
                          {i.label}
                        </Text>{' '}
                        {i.value}
                      </Text>
                    ))}
                    {phone(row.patient) && <Text size="sm">{phone(row.patient)}</Text>}
                  </Table.Td>
                  <Table.Td>
                    <VisitStatus row={row} />
                  </Table.Td>
                  <Table.Td>
                    <AlertBadges row={row} clinical={clinical} />
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}

        {data && scope === 'all' && (offset > 0 || data.more) && (
          <Group justify="center">
            <Button
              variant="default"
              disabled={offset === 0}
              onClick={() => setOffset((o) => Math.max(0, o - PageSize))}
            >
              Previous
            </Button>
            <Button variant="default" disabled={!data.more} onClick={() => setOffset((o) => o + PageSize)}>
              Next
            </Button>
          </Group>
        )}
      </Stack>
    </Document>
  );
}

function patientName(patient: Patient): string {
  return patient.name?.[0] ? formatHumanName(patient.name[0]) : 'Unnamed patient';
}

function details(patient: Patient): string {
  return [formatKenyaAge(patient.birthDate), patient.gender].filter(Boolean).join(' · ');
}

function phone(patient: Patient): string | undefined {
  return patient.telecom?.find((t) => t.system === 'phone')?.value;
}

/**
 * The patient's photo (or initials), with a bell dot when something is new for me.
 * @param props - The component props.
 * @param props.row - The list row.
 * @returns The avatar.
 */
function PatientPhoto(props: { readonly row: PatientListRow }): JSX.Element {
  const { row } = props;
  const photo = row.patient.photo?.find((p) => p.url || p.data);
  const src =
    photo?.url ?? (photo?.data ? `data:${photo.contentType ?? 'image/jpeg'};base64,${photo.data}` : undefined);
  const initials = patientName(row.patient)
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');
  const news = row.newMessages + row.newResults;
  return (
    <Indicator disabled={news === 0} label={news} size={18} color="red" offset={4}>
      <Avatar src={src} radius="xl" size={44} color="cyan">
        {initials}
      </Avatar>
    </Indicator>
  );
}

function VisitStatus({ row }: { readonly row: PatientListRow }): JSX.Element | null {
  if (!row.visit) {
    return (
      <Text size="sm" c="dimmed">
        Not in today
      </Text>
    );
  }
  const stage = getVisitStage(row.visit.status);
  const priority = getTriagePriority(row.visit);
  return (
    <Group gap={4}>
      {priority && priority.code !== 'R' && (
        <Badge color={priority.color} variant="filled" c={priority.color === 'yellow' ? 'dark' : undefined}>
          {priority.label}
        </Badge>
      )}
      {stage && <Badge color={stage.color}>{stage.label}</Badge>}
      <Text size="xs" c="dimmed">
        {formatWaitingTime(row.visit)}
      </Text>
    </Group>
  );
}

function AlertBadges({ row, clinical }: { readonly row: PatientListRow; readonly clinical: boolean }): JSX.Element {
  return (
    <Group gap={4}>
      {row.unverified && (
        <Badge color="red" variant="outline">
          Not DHA verified
        </Badge>
      )}
      {clinical && row.allergies.length > 0 && (
        <Tooltip label={row.allergies.join(', ')}>
          <Badge color="red" variant="filled" leftSection={<IconAlertTriangle size={12} />}>
            Allergy: {row.allergies.slice(0, 2).join(', ')}
            {row.allergies.length > 2 ? ` +${row.allergies.length - 2}` : ''}
          </Badge>
        </Tooltip>
      )}
      {clinical && row.alerts.length > 0 && (
        <Tooltip label={row.alerts.slice(0, 3).join(' · ')} multiline w={320}>
          <Badge color="orange" variant="filled">
            {row.alerts.length} serious alert{row.alerts.length > 1 ? 's' : ''}
          </Badge>
        </Tooltip>
      )}
      {row.newResults > 0 && (
        <Badge color="blue" variant="light" leftSection={<IconBell size={12} />}>
          {row.newResults} new result{row.newResults > 1 ? 's' : ''}
        </Badge>
      )}
      {row.newMessages > 0 && (
        <Badge color="grape" variant="light" leftSection={<IconBell size={12} />}>
          {row.newMessages} message{row.newMessages > 1 ? 's' : ''}
        </Badge>
      )}
    </Group>
  );
}
