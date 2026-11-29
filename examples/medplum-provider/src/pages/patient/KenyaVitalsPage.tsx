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
import { canCreate, groupVitals, latestVitals, VitalColumns, VitalSearchCodes } from '../../utils/kenyaChart';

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
          <LatestVitalsGrid latest={latest} />
          <ScrollArea>
            <Table striped verticalSpacing="sm" miw={600}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Taken</Table.Th>
                  {columns.map((c) => (
                    <Table.Th key={c.key}>
                      {c.label} <Text span size="xs" c="dimmed">({c.unit})</Text>
                    </Table.Th>
                  ))}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {rows.map((r) => (
                  <Table.Tr key={r.time}>
                    <Table.Td>{formatDateTime(r.time)}</Table.Td>
                    {columns.map((c) => (
                      <Table.Td key={c.key}>{r.values[c.key] ?? ''}</Table.Td>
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
 * @returns The tiles.
 */
export function LatestVitalsGrid({ latest }: { readonly latest: Record<string, { value: string; time: string }> }): JSX.Element {
  return (
    <SimpleGrid cols={{ base: 2, xs: 3, md: 4 }} spacing="sm">
      {VitalColumns.filter((c) => latest[c.key]).map((c) => (
        <Card key={c.key} withBorder padding="sm" radius="md">
          <Text size="xs" c="dimmed">
            {c.label}
          </Text>
          <Text fw={600} fz="lg">
            {latest[c.key].value}{' '}
            <Text span size="xs" c="dimmed">
              {c.unit}
            </Text>
          </Text>
          <Text size="xs" c="dimmed">
            {formatDateTime(latest[c.key].time)}
          </Text>
        </Card>
      ))}
    </SimpleGrid>
  );
}
