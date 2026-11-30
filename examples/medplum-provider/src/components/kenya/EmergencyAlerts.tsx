// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Button, Group, Paper, Text } from '@mantine/core';
import type { WithId } from '@medplum/core';
import { formatHumanName } from '@medplum/core';
import type { Bundle, Encounter, Patient } from '@medplum/fhirtypes';
import { useMedplum } from '@medplum/react';
import { IconAlertTriangle } from '@tabler/icons-react';
import type { JSX } from 'react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { formatWaitingTime, getTriagePriority, isStaleVisit } from '../../utils/visits';
import { askForBrowserNotifications, kenyaAlert } from './kenyaAlert';

/** How often open visits are checked for new emergencies. */
const PollMs = 15_000;

interface WaitingEmergency {
  readonly encounter: WithId<Encounter>;
  readonly name: string;
}

/**
 * Emergencies on every page for clinical staff: a patient triaged (or checked in) as an emergency
 * sounds a loud alert at once, with a browser notification when the app is in another tab, and a red
 * bar stays at the top until a clinician starts seeing them.
 * @returns The red bar while an emergency waits, otherwise nothing.
 */
export function EmergencyAlerts(): JSX.Element | null {
  const medplum = useMedplum();
  const navigate = useNavigate();
  const seen = useRef<Set<string>>(undefined);
  const [waiting, setWaiting] = useState<WaitingEmergency[]>([]);

  useEffect(() => {
    askForBrowserNotifications();
    let stopped = false;
    const tick = async (): Promise<void> => {
      const bundle: Bundle = await medplum.search(
        'Encounter',
        { status: 'arrived,triaged', _include: 'Encounter:subject', _count: '200' },
        { cache: 'no-cache' }
      );
      if (stopped) {
        return;
      }
      const patients = new Map<string, Patient>();
      for (const e of bundle.entry ?? []) {
        if (e.resource?.resourceType === 'Patient') {
          patients.set(`Patient/${e.resource.id}`, e.resource);
        }
      }
      const emergencies = (bundle.entry ?? [])
        .map((e) => e.resource)
        .filter(
          (r): r is WithId<Encounter> =>
            r?.resourceType === 'Encounter' && getTriagePriority(r)?.code === 'EM' && !isStaleVisit(r)
        )
        .map((encounter) => {
          const patient = encounter.subject?.reference ? patients.get(encounter.subject.reference) : undefined;
          const name = patient?.name?.[0] ? formatHumanName(patient.name[0]) : 'Patient';
          return { encounter, name };
        });
      setWaiting(emergencies);
      const before = seen.current;
      seen.current = new Set(emergencies.map((e) => e.encounter.id));
      // The first look (page load) only learns what is there; the bar already shows it
      const fresh = before ? emergencies.filter((e) => !before.has(e.encounter.id)) : [];
      for (const e of fresh) {
        kenyaAlert(
          `EMERGENCY: ${e.name}`,
          `${e.encounter.reasonCode?.[0]?.text ?? 'Triaged as an emergency'}. See now.`,
          true,
          'red',
          () => openPatient(e)
        );
      }
    };
    const openPatient = (e: WaitingEmergency): void => {
      const ref = e.encounter.subject?.reference;
      if (ref?.startsWith('Patient/')) {
        navigate(`/${ref}`)?.catch(console.error);
      }
    };
    const run = (): void => {
      tick().catch(() => undefined);
    };
    run();
    const timer = setInterval(run, PollMs);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [medplum, navigate]);

  if (waiting.length === 0) {
    return null;
  }
  return (
    <Paper
      radius={0}
      px="md"
      py={6}
      bg="red.7"
      data-testid="emergency-bar"
      style={{ position: 'sticky', top: 0, zIndex: 150 }}
    >
      <Group gap="sm" wrap="wrap">
        <IconAlertTriangle color="white" size={20} />
        <Text c="white" fw={700} size="sm">
          {waiting.length === 1 ? 'Emergency waiting:' : `${waiting.length} emergencies waiting:`}
        </Text>
        {waiting.slice(0, 4).map((e) => (
          <Button
            key={e.encounter.id}
            size="compact-sm"
            variant="white"
            color="red"
            onClick={() => navigate(`/${e.encounter.subject?.reference}`)?.catch(console.error)}
          >
            {e.name} · {formatWaitingTime(e.encounter)}
          </Button>
        ))}
      </Group>
    </Paper>
  );
}
