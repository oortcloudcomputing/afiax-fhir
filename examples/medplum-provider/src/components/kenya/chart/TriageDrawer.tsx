// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Alert, Badge, Button, Divider, Drawer, Group, Radio, Stack, Text, Textarea } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { showNotification } from '@mantine/notifications';
import { formatDateTime, normalizeErrorString } from '@medplum/core';
import type { Observation } from '@medplum/fhirtypes';
import { KenyaVitalSignsForm } from '@medplum/kenya-react';
import { useMedplum } from '@medplum/react';
import { IconCheck } from '@tabler/icons-react';
import type { JSX } from 'react';
import { useCallback, useEffect, useState } from 'react';
import type { OpenVisit } from '../../../hooks/useOpenVisit';
import type { TriageResult } from '../../../utils/visits';
import { getTriagePriority, TriagePriorities, triageVisit } from '../../../utils/visits';
import { kenyaAlert } from '../kenyaAlert';

export interface TriageDrawerProps {
  readonly opened: boolean;
  readonly onClose: () => void;
  readonly openVisit: OpenVisit;
  /** Called after vitals are saved or the visit moves on, so the chart reloads. */
  readonly onChanged?: () => void;
}

/**
 * Nurse triage in a side panel beside the chart (full screen on a phone), patterned on KenyaEMR 3's
 * triage form and Epic's ED triage: vitals, the reason for the visit, a red/yellow/green priority,
 * then Send to clinician. Emergency patients go to the top of the clinician's list.
 * @param props - The component props.
 * @param props.opened - Whether the panel is open.
 * @param props.onClose - Closes the panel.
 * @param props.openVisit - The patient's visit today.
 * @param props.onChanged - Called after vitals are saved or the visit moves on.
 * @returns The drawer.
 */
export function TriageDrawer({ opened, onClose, openVisit, onChanged }: TriageDrawerProps): JSX.Element {
  const medplum = useMedplum();
  const isPhone = useMediaQuery('(max-width: 37.5em)');
  const { visit } = openVisit;
  const [vitals, setVitals] = useState<Observation[]>();
  const [showVitalsForm, setShowVitalsForm] = useState(false);
  const [priority, setPriority] = useState<TriageResult['priority']>();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const visitId = visit?.id;

  const loadVitals = useCallback(async (): Promise<void> => {
    if (!visitId) {
      setVitals([]);
      return;
    }
    const list = await medplum.searchResources(
      'Observation',
      { encounter: `Encounter/${visitId}`, category: 'vital-signs', _count: '50', _sort: '-date' },
      { cache: 'no-cache' }
    );
    setVitals(list);
    setShowVitalsForm(list.length === 0);
  }, [medplum, visitId]);

  // Start from what is already on the visit each time the panel opens
  useEffect(() => {
    if (!opened) {
      return;
    }
    setPriority(visit ? getTriagePriority(visit)?.code : undefined);
    setReason(visit?.reasonCode?.[0]?.text ?? '');
    loadVitals().catch(() => setVitals([]));
  }, [opened, visit, loadVitals]);

  const send = async (): Promise<void> => {
    if (!visit || !priority) {
      return;
    }
    setBusy(true);
    try {
      await triageVisit(medplum, visit, { priority, reason });
      await openVisit.reload();
      onChanged?.();
      if (priority === 'EM') {
        // Not silent: the nurse hears it too, and every clinician's screen alerts within seconds
        kenyaAlert(
          'EMERGENCY sent to the clinicians',
          'All clinicians are alerted now. Stay with the patient and start emergency care.',
          true,
          'red',
          () => undefined
        );
      } else {
        showNotification({ color: 'green', message: 'Triage done: sent to the clinician' });
      }
      onClose();
    } catch (err) {
      showNotification({ color: 'red', message: normalizeErrorString(err) });
    } finally {
      setBusy(false);
    }
  };

  const waiting = visit?.status === 'arrived';

  return (
    <Drawer
      opened={opened}
      onClose={onClose}
      position="right"
      size={isPhone ? '100%' : 'lg'}
      title={<Text fw={600}>Triage</Text>}
    >
      {!visit && <Alert color="blue">Check the patient in first; triage belongs to today&apos;s visit.</Alert>}
      {visit && (
        <Stack gap="lg">
          {!waiting && (
            <Alert color="gray">
              Already triaged. Changes here update the priority and reason; the patient stays where they are.
            </Alert>
          )}

          <Stack gap="xs">
            <Text fw={600}>1. Vitals</Text>
            {vitals && vitals.length > 0 && !showVitalsForm && (
              <Group justify="space-between">
                <Group gap={6}>
                  <IconCheck size={18} color="var(--mantine-color-green-7)" />
                  <Text size="sm">
                    {vitals.length} reading{vitals.length > 1 ? 's' : ''} recorded, last at{' '}
                    {formatDateTime(vitals[0].effectiveDateTime ?? vitals[0].meta?.lastUpdated)}
                  </Text>
                </Group>
                <Button variant="subtle" size="xs" onClick={() => setShowVitalsForm(true)}>
                  Record again
                </Button>
              </Group>
            )}
            {showVitalsForm && (
              <KenyaVitalSignsForm
                encounter={visit}
                onSaved={() => {
                  onChanged?.();
                  loadVitals().catch(console.error);
                }}
              />
            )}
          </Stack>

          <Divider />

          <Textarea
            label="2. Reason for visit"
            description="In the patient's words, e.g. fever and cough for 3 days"
            autosize
            minRows={2}
            value={reason}
            onChange={(e) => setReason(e.currentTarget.value)}
          />

          <Radio.Group
            label="3. Priority"
            description="Check emergency signs first (ETAT for children)"
            value={priority ?? null}
            onChange={(v) => setPriority(v as TriageResult['priority'])}
          >
            <Stack gap="xs" mt="xs">
              {TriagePriorities.map((p) => (
                <Radio.Card key={p.code} value={p.code} p="sm" radius="md" data-testid={`triage-${p.code}`}>
                  <Group wrap="nowrap" align="flex-start">
                    <Radio.Indicator color={p.color} />
                    <Stack gap={2}>
                      <Badge color={p.color} variant="filled" size="lg" c={p.color === 'yellow' ? 'dark' : undefined}>
                        {p.label}
                      </Badge>
                      <Text size="sm" c="dimmed">
                        {p.hint}
                      </Text>
                    </Stack>
                  </Group>
                </Radio.Card>
              ))}
            </Stack>
          </Radio.Group>

          {vitals?.length === 0 && (
            <Text size="sm" c="orange.8">
              No vitals yet. You can still send an emergency patient straight through.
            </Text>
          )}

          <Button size="md" disabled={!priority} loading={busy} onClick={() => send()}>
            {waiting ? 'Send to clinician' : 'Save triage'}
          </Button>
        </Stack>
      )}
    </Drawer>
  );
}
