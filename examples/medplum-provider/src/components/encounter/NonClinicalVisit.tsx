// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Badge, Card, Group, Loader, Stack, Text, Title } from '@mantine/core';
import { AccessPolicyInteraction, accessPolicySupportsInteraction, formatDateTime } from '@medplum/core';
import type { Encounter, Patient, Reference } from '@medplum/fhirtypes';
import { KenyaPatientCover, KenyaVisitBillPanel } from '@medplum/kenya-react';
import { useMedplum, useResource } from '@medplum/react';
import type { JSX } from 'react';
import { getVisitStage } from '../../utils/visits';

/**
 * A visit as front desk and cashier staff see it: when it was, where it stands, and its money side
 * (cover; for the cashier also the bill and SHA claim). No notes, diagnoses or orders.
 * @param props - The component props.
 * @param props.encounter - The visit.
 * @returns The visit view.
 */
export function NonClinicalVisit(props: { readonly encounter: Reference<Encounter> }): JSX.Element {
  const medplum = useMedplum();
  const encounter = useResource(props.encounter);
  const patient = useResource(encounter?.subject as Reference<Patient> | undefined);
  if (!encounter || !patient) {
    return <Loader m="md" />;
  }
  const stage = getVisitStage(encounter.status);
  const policy = medplum.getAccessPolicy();
  const bills = !policy || accessPolicySupportsInteraction(policy, AccessPolicyInteraction.SEARCH, 'ChargeItem');
  return (
    <Stack gap="md" p="md">
      <Card withBorder>
        <Group justify="space-between">
          <Stack gap={2}>
            <Title order={4}>Visit</Title>
            <Text size="sm" c="dimmed">
              {formatDateTime(encounter.period?.start)}
              {encounter.period?.end ? ` – ${formatDateTime(encounter.period.end)}` : ''}
              {encounter.participant?.[0]?.individual?.display
                ? ` · ${encounter.participant[0].individual.display}`
                : ''}
            </Text>
          </Stack>
          <Badge color={stage?.color ?? 'gray'}>{stage?.label ?? encounter.status}</Badge>
        </Group>
      </Card>
      {bills ? (
        <KenyaVisitBillPanel encounterRef={`Encounter/${encounter.id}`} patient={patient} />
      ) : (
        <Card withBorder>
          <Title order={5} mb="sm">
            Insurance cover
          </Title>
          <KenyaPatientCover patient={patient} />
        </Card>
      )}
    </Stack>
  );
}
