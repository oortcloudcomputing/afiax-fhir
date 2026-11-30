// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Button, Card, Group, Loader, ScrollArea, SimpleGrid, Stack, Table, Text, Title } from '@mantine/core';
import { formatDateTime } from '@medplum/core';
import type { Observation } from '@medplum/fhirtypes';
import { useMedplum } from '@medplum/react';
import { IconActivityHeartbeat } from '@tabler/icons-react';
import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { useKenyaChart } from '../../components/kenya/chart/KenyaChartContext';
import { usePatient } from '../../hooks/usePatient';
import {
  canCreate,
  childAgeMonths,
  flagVitalText,
  groupVitals,
  latestVitals,
  VitalColumns,
  VitalLevelColors,
  VitalSearchCodes,
} from '../../utils/kenyaChart';

/**
 * Hook: the patient's vital-sign Observations, newest first (reloads when the chart changes).
 * @param patientId - The patient's id.
 * @returns The Observations, or undefined while loading.
 */
export function usePatientVitals(patientId: string | undefined): Observation[] | undefined {
  const medplum = useMedplum();
  const version = useKenyaChart()?.version;
  const [vitals, setVitals] = useState<Observation[]>();
  useEffect(() => {
    if (!patientId) {
      return;
    }
    medplum
      .searchResources(
        'Observation',
        { subject: `Patient/${patientId}`, code: VitalSearchCodes, _sort: '-date', _count: '200' },
        { cache: 'no-cache' }
      )
      .then(setVitals)
      .catch(() => setVitals([]));
  }, [medplum, patientId, version]);
  return vitals;
}

/**
 * The Vitals page of the Kenya chart: the latest reading of each vital sign, then every set of
 * readings as a flowsheet (newest first).
 * @returns The page.
 */
export function KenyaVitalsPage(): JSX.Element {
  const medplum = useMedplum();
  const patient = usePatient();
  const chart = useKenyaChart();
  const vitals = usePatientVitals(patient?.id);
  const canRecord = canCreate(medplum.getAccessPolicy(), 'Observation');
  const ageMonths = childAgeMonths(patient?.birthDate);

  if (!vitals) {
    return <Loader m="md" />;
  }
  const rows = groupVitals(vitals);
  const latest = latestVitals(vitals);
  const columns = VitalColumns.filter((c) => rows.some((r) => r.values[c.key]));

  return (
    <Stack p="md" gap="md">
      <Group justify="space-between">
        <Title order={4}>Vitals</Title>
        {chart && canRecord && (
          <Button leftSection={<IconActivityHeartbeat size={18} />} onClick={chart.recordVitals}>
            Record vitals
          </Button>
        )}
      </Group>
      {rows.length === 0 ? (
        <Text c="dimmed">No vitals recorded yet.</Text>
      ) : (
        <>
          <LatestVitalsGrid latest={latest} ageMonths={ageMonths} />
          <ScrollArea>
            <Table striped verticalSpacing="sm" miw={600}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Taken</Table.Th>
                  {columns.map((c) => (
                    <Table.Th key={c.key}>
                      {c.label}{' '}
                      <Text span size="xs" c="dimmed">
                        ({c.unit})
                      </Text>
                    </Table.Th>
                  ))}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {rows.map((r) => (
                  <Table.Tr key={r.time}>
                    <Table.Td>{formatDateTime(r.time)}</Table.Td>
                    {columns.map((c) => (
                      <VitalCell key={c.key} vitalKey={c.key} value={r.values[c.key]} ageMonths={ageMonths} />
                    ))}
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </ScrollArea>
        </>
      )}
    </Stack>
  );
}

/**
 * The latest value of each vital sign as tiles.
 * @param props - The component props.
 * @param props.latest - The latest value per vital sign key.
 * @param props.ageMonths - A child's age in months (child limits); undefined for an adult.
 * @returns The tiles.
 */
export function LatestVitalsGrid({
  latest,
  ageMonths,
}: {
  readonly latest: Record<string, { value: string; time: string }>;
  /** A child's age in months (child limits); undefined for an adult. */
  readonly ageMonths?: number;
}): JSX.Element {
  return (
    <SimpleGrid cols={{ base: 2, xs: 3, md: 4 }} spacing="sm">
      {VitalColumns.filter((c) => latest[c.key]).map((c) => {
        const flag = flagVitalText(c.key, latest[c.key].value, ageMonths);
        const color = flag ? VitalLevelColors[flag.level] : undefined;
        return (
          <Card
            key={c.key}
            withBorder
            padding="sm"
            radius="md"
            data-vital-level={flag?.level}
            bg={color ? `${color}.0` : undefined}
            style={color ? { borderColor: `var(--mantine-color-${color}-6)` } : undefined}
          >
            <Text size="xs" c="dimmed">
              {c.label}
            </Text>
            <Text fw={600} fz="lg" c={color ? `${color}.8` : undefined}>
              {latest[c.key].value}{' '}
              <Text span size="xs" c="dimmed">
                {c.unit}
              </Text>
            </Text>
            {flag?.label && flag.level !== 'normal' && (
              <Text size="xs" fw={600} c={`${color}.8`}>
                {flag.label}
              </Text>
            )}
            <Text size="xs" c="dimmed">
              {formatDateTime(latest[c.key].time)}
            </Text>
          </Card>
        );
      })}
    </SimpleGrid>
  );
}

function VitalCell(props: {
  readonly vitalKey: string;
  readonly value: string | undefined;
  readonly ageMonths?: number;
}): JSX.Element {
  const flag = flagVitalText(props.vitalKey, props.value, props.ageMonths);
  const color = flag ? VitalLevelColors[flag.level] : undefined;
  return (
    <Table.Td bg={color ? `${color}.0` : undefined} title={flag?.label}>
      <Text span size="sm" fw={color ? 700 : undefined} c={color ? `${color}.8` : undefined}>
        {props.value ?? ''}
      </Text>
    </Table.Td>
  );
}
