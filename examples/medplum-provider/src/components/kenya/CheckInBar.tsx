// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Badge, Button, Group, Paper, Text } from '@mantine/core';
import { showNotification } from '@mantine/notifications';
import type { WithId } from '@medplum/core';
import { AccessPolicyInteraction, accessPolicySupportsInteraction, normalizeErrorString } from '@medplum/core';
import type { Encounter, Patient } from '@medplum/fhirtypes';
import { useMedplum } from '@medplum/react';
import { IconDoorEnter } from '@tabler/icons-react';
import type { JSX } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { checkInPatient, formatWaitingTime, getVisitStage, isOnTodaysBoard } from '../../utils/visits';

/**
 * Above the patient's chart: whether the patient is in the facility today, and the Check in button
 * that puts them on today's visit board (waiting for triage).
 * @param props - The component props.
 * @param props.patient - The patient.
 * @returns The bar.
 */
export function CheckInBar({ patient }: { readonly patient: Patient }): JSX.Element | null {
  const medplum = useMedplum();
  const navigate = useNavigate();
  const [visit, setVisit] = useState<WithId<Encounter> | null>();
  const [busy, setBusy] = useState(false);
  const policy = medplum.getAccessPolicy();
  const canCheckIn = !policy || accessPolicySupportsInteraction(policy, AccessPolicyInteraction.CREATE, 'Encounter');

  const load = useCallback(async (): Promise<void> => {
    const visits = await medplum.searchResources(
      'Encounter',
      { subject: `Patient/${patient.id as string}`, status: 'arrived,triaged,in-progress,planned', _sort: '-date', _count: '10' },
      { cache: 'no-cache' }
    );
    setVisit(visits.find((v) => isOnTodaysBoard(v) && v.status !== 'planned') ?? null);
  }, [medplum, patient.id]);

  useEffect(() => {
    load().catch(() => setVisit(null));
  }, [load]);

  const checkIn = async (): Promise<void> => {
    setBusy(true);
    try {
      setVisit(await checkInPatient(medplum, patient));
      showNotification({ color: 'green', message: 'Checked in: waiting for triage' });
    } catch (err) {
      showNotification({ color: 'red', message: normalizeErrorString(err) });
    } finally {
      setBusy(false);
    }
  };

  if (visit === undefined) {
    return null;
  }
  const stage = visit ? getVisitStage(visit.status) : undefined;
  return (
    <Paper withBorder px="md" py="xs" mb="xs">
      <Group justify="space-between" wrap="wrap" gap="xs">
        {stage && visit ? (
          <Group gap="xs">
            <Text size="sm" fw={500}>
              In the facility
            </Text>
            <Badge color={stage.color}>{stage.label}</Badge>
            <Text size="sm" c="dimmed">
              {formatWaitingTime(visit)}
            </Text>
          </Group>
        ) : (
          <Text size="sm" c="dimmed">
            Not checked in today
          </Text>
        )}
        <Group gap="xs">
          {!visit && canCheckIn && (
            <Button size="xs" leftSection={<IconDoorEnter size={16} />} loading={busy} onClick={() => checkIn()}>
              Check in
            </Button>
          )}
          <Button size="xs" variant="subtle" onClick={() => navigate('/kenya/visits')?.catch(console.error)}>
            Today&apos;s visits
          </Button>
        </Group>
      </Group>
    </Paper>
  );
}
