// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Anchor, Badge, Card, Group, Loader, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { formatDate, formatDateTime } from '@medplum/core';
import type {
  Condition,
  DiagnosticReport,
  Encounter,
  MedicationRequest,
  Patient,
  ResourceType,
} from '@medplum/fhirtypes';
import { PatientClinicalSummaryPanel } from '@medplum/kenya-react';
import { useMedplum } from '@medplum/react';
import type { JSX, ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useKenyaChart } from '../../components/kenya/chart/KenyaChartContext';
import { usePatient } from '../../hooks/usePatient';
import { canRead, childAgeMonths, latestVitals } from '../../utils/kenyaChart';
import { getVisitStage } from '../../utils/visits';
import { LatestVitalsGrid, usePatientVitals } from './KenyaVitalsPage';
import { formatPatientPageTabUrl, getKenyaChartTabs } from './PatientPage.utils';

/**
 * The one-page summary the Kenya chart opens on: latest vitals, problems, current medicines, recent
 * visits and results, then allergies, medicine history and growth. Each card shows only when the role
 * may read that record.
 * @returns The summary page.
 */
export function KenyaSummaryPage(): JSX.Element {
  const patient = usePatient();
  if (!patient?.id) {
    return <Loader m="md" />;
  }
  return <SummaryContent key={patient.id} patient={patient} />;
}

function SummaryContent({ patient }: { readonly patient: Patient }): JSX.Element {
  const medplum = useMedplum();
  const policy = medplum.getAccessPolicy();
  const version = useKenyaChart()?.version;
  const ref = `Patient/${patient.id as string}`;
  const vitals = usePatientVitals(canRead(policy, 'Observation') ? patient.id : undefined);
  const conditions = useList<Condition>('Condition', { subject: ref, _count: '50', _sort: '-recorded-date' }, version);
  const medicines = useList<MedicationRequest>(
    'MedicationRequest',
    { subject: ref, status: 'active,on-hold', _count: '20', _sort: '-authoredon' },
    version
  );
  const visits = useList<Encounter>('Encounter', { subject: ref, _count: '5', _sort: '-date' }, version);
  const results = useList<DiagnosticReport>(
    'DiagnosticReport',
    { subject: ref, _count: '5', _sort: '-issued' },
    version
  );

  const problems = conditions?.filter((c) => {
    const status = c.clinicalStatus?.coding?.[0]?.code;
    return !status || status === 'active' || status === 'recurrence' || status === 'relapse';
  });
  const latest = vitals ? latestVitals(vitals) : undefined;

  return (
    <Stack p="md" gap="md">
      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
        {canRead(policy, 'Observation') && (
          <SummaryCard title="Latest vitals" tab="vitals" patient={patient} loading={!latest}>
            {latest && Object.keys(latest).length > 0 ? (
              <LatestVitalsGrid latest={latest} ageMonths={childAgeMonths(patient.birthDate)} />
            ) : (
              <Text c="dimmed">No vitals recorded yet.</Text>
            )}
          </SummaryCard>
        )}
        {canRead(policy, 'Condition') && (
          <SummaryCard title="Problems and diagnoses" tab="timeline" patient={patient} loading={!problems}>
            <ItemList
              empty="No problems recorded."
              items={(problems ?? []).map((c) => ({
                key: c.id as string,
                text: c.code?.text ?? c.code?.coding?.[0]?.display ?? 'Unnamed condition',
                note: (c.recordedDate ?? c.onsetDateTime) ? formatDate(c.recordedDate ?? c.onsetDateTime) : undefined,
              }))}
            />
          </SummaryCard>
        )}
        {canRead(policy, 'MedicationRequest') && (
          <SummaryCard title="Current medicines" tab="meds" patient={patient} loading={!medicines}>
            <ItemList
              empty="No current medicines."
              items={(medicines ?? []).map((m) => ({
                key: m.id as string,
                text:
                  m.medicationCodeableConcept?.text ??
                  m.medicationCodeableConcept?.coding?.[0]?.display ??
                  m.medicationReference?.display ??
                  'Medicine',
                note: m.dosageInstruction?.[0]?.text,
              }))}
            />
          </SummaryCard>
        )}
        {canRead(policy, 'Encounter') && (
          <SummaryCard title="Recent visits" tab="encounter" patient={patient} loading={!visits}>
            <ItemList
              empty="No visits yet."
              items={(visits ?? []).map((v) => ({
                key: v.id as string,
                text: v.type?.[0]?.text ?? v.type?.[0]?.coding?.[0]?.display ?? 'Visit',
                note: v.period?.start ? formatDateTime(v.period.start) : undefined,
                badge: getVisitStage(v.status)?.label ?? (v.status === 'finished' ? 'Finished' : v.status),
                href: `/Patient/${patient.id as string}/Encounter/${v.id as string}`,
              }))}
            />
          </SummaryCard>
        )}
        {canRead(policy, 'DiagnosticReport') && (
          <SummaryCard title="Recent results" tab="labs" patient={patient} loading={!results}>
            <ItemList
              empty="No results yet."
              items={(results ?? []).map((r) => ({
                key: r.id as string,
                text: r.code?.text ?? r.code?.coding?.[0]?.display ?? 'Result',
                note: r.issued ? formatDateTime(r.issued) : undefined,
                badge: r.status === 'final' ? 'Final' : r.status,
              }))}
            />
          </SummaryCard>
        )}
      </SimpleGrid>
      {canRead(policy, 'AllergyIntolerance') && <PatientClinicalSummaryPanel patient={patient} />}
    </Stack>
  );
}

function useList<T>(
  resourceType: ResourceType,
  query: Record<string, string>,
  version: number | undefined
): T[] | undefined {
  const medplum = useMedplum();
  const policy = medplum.getAccessPolicy();
  const [list, setList] = useState<T[]>();
  const key = JSON.stringify(query);
  useEffect(() => {
    if (!canRead(policy, resourceType)) {
      return;
    }
    medplum
      .searchResources(resourceType, JSON.parse(key) as Record<string, string>, { cache: 'no-cache' })
      .then((r) => setList(r as unknown as T[]))
      .catch(() => setList([]));
  }, [medplum, policy, resourceType, key, version]);
  return list;
}

interface SummaryCardProps {
  readonly title: string;
  readonly tab: string;
  readonly patient: Patient;
  readonly loading: boolean;
  readonly children: ReactNode;
}

function SummaryCard({ title, tab, patient, loading, children }: SummaryCardProps): JSX.Element {
  const navigate = useNavigate();
  const target = getKenyaChartTabs().find((t) => t.id === tab);
  return (
    <Card withBorder radius="md" padding="md">
      <Group justify="space-between" mb="sm">
        <Title order={5}>{title}</Title>
        {target && (
          <Anchor
            size="sm"
            onClick={() => navigate(formatPatientPageTabUrl(patient.id as string, target))?.catch(console.error)}
          >
            See all
          </Anchor>
        )}
      </Group>
      {loading ? <Loader size="sm" /> : children}
    </Card>
  );
}

interface Item {
  readonly key: string;
  readonly text: string;
  readonly note?: string;
  readonly badge?: string;
  readonly href?: string;
}

function ItemList({ items, empty }: { readonly items: Item[]; readonly empty: string }): JSX.Element {
  const navigate = useNavigate();
  if (items.length === 0) {
    return <Text c="dimmed">{empty}</Text>;
  }
  return (
    <Stack gap={0}>
      {items.map((item) => (
        <Group
          key={item.key}
          justify="space-between"
          wrap="nowrap"
          mih={48}
          style={{
            borderBottom: '1px solid var(--mantine-color-default-border)',
            cursor: item.href ? 'pointer' : undefined,
          }}
          onClick={item.href ? () => navigate(item.href as string)?.catch(console.error) : undefined}
        >
          <Stack gap={0}>
            <Text size="sm" fw={500}>
              {item.text}
            </Text>
            {item.note && (
              <Text size="xs" c="dimmed">
                {item.note}
              </Text>
            )}
          </Stack>
          {item.badge && (
            <Badge variant="light" color="gray">
              {item.badge}
            </Badge>
          )}
        </Group>
      ))}
    </Stack>
  );
}
