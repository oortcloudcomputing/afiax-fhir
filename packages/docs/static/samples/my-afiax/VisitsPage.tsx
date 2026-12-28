import { Badge, Group, Stack, Text, Title } from '@mantine/core';
import { formatDateTime, getReferenceString } from '@medplum/core';
import type { Appointment, Patient } from '@medplum/fhirtypes';
import { Document, useMedplum } from '@medplum/react';
import type { JSX } from 'react';
import { InfoSection } from '../components/InfoSection';

export function VisitsPage(): JSX.Element {
  const medplum = useMedplum();
  const patient = medplum.getProfile() as Patient;
  const visits = medplum
    .searchResources('Appointment', { patient: getReferenceString(patient), _sort: 'date', _count: '50' })
    .read();
  const now = new Date().toISOString();

  return (
    <Document width={800}>
      <Title mb="lg">Clinic visits</Title>
      <VisitList title="Coming up" visits={visits.filter((v) => (v.start ?? '') >= now)} />
      <VisitList title="Past visits" visits={visits.filter((v) => (v.start ?? '') < now)} />
    </Document>
  );
}

function VisitList({ title, visits }: { readonly title: string; readonly visits: Appointment[] }): JSX.Element {
  return (
    <InfoSection title={title}>
      <Stack p="md">
        {visits.length === 0 && <Text c="dimmed">Nothing here yet.</Text>}
        {visits.map((visit) => (
          <Group key={visit.id} justify="space-between">
            <div>
              <Text fw={500}>{visit.description ?? 'Visit'}</Text>
              <Text size="sm" c="dimmed">
                {formatDateTime(visit.start)}
                {' · '}
                {visit.participant.find((p) => !p.actor?.reference?.startsWith('Patient/'))?.actor?.display}
              </Text>
            </div>
            <Badge variant="light">{visit.status}</Badge>
          </Group>
        ))}
      </Stack>
    </InfoSection>
  );
}
