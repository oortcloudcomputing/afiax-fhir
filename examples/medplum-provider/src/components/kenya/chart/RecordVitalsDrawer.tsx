// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Alert, Button, Drawer, Stack, Text } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { showNotification } from '@mantine/notifications';
import { normalizeErrorString } from '@medplum/core';
import { KenyaVitalSignsForm } from '@medplum/kenya-react';
import type { JSX } from 'react';
import { useState } from 'react';
import type { OpenVisit } from '../../../hooks/useOpenVisit';

export interface RecordVitalsDrawerProps {
  readonly opened: boolean;
  readonly onClose: () => void;
  readonly openVisit: OpenVisit;
  /** Whether the user may check the patient in (create an Encounter). */
  readonly canCheckIn: boolean;
  readonly onSaved?: () => void;
}

/**
 * Record vitals in a side panel beside the chart (full screen on a phone). Readings belong to today's
 * visit; a patient who is not checked in yet is checked in first, so vitals never need a visit set up.
 * @param props - The component props.
 * @param props.opened - Whether the panel is open.
 * @param props.onClose - Closes the panel.
 * @param props.openVisit - The patient's visit today.
 * @param props.canCheckIn - Whether the user may check the patient in.
 * @param props.onSaved - Called after the readings are saved.
 * @returns The drawer.
 */
export function RecordVitalsDrawer({ opened, onClose, openVisit, canCheckIn, onSaved }: RecordVitalsDrawerProps): JSX.Element {
  const isPhone = useMediaQuery('(max-width: 37.5em)');
  const [busy, setBusy] = useState(false);
  const { visit } = openVisit;

  const checkIn = async (): Promise<void> => {
    setBusy(true);
    try {
      await openVisit.checkIn();
    } catch (err) {
      showNotification({ color: 'red', message: normalizeErrorString(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Drawer
      opened={opened}
      onClose={onClose}
      position="right"
      size={isPhone ? '100%' : 'lg'}
      title={<Text fw={600}>Record vitals</Text>}
    >
      {visit ? (
        <KenyaVitalSignsForm
          encounter={visit}
          onSaved={() => {
            onSaved?.();
            onClose();
          }}
        />
      ) : (
        <Stack>
          <Alert color="blue">Vitals are saved to today&apos;s visit. This patient is not checked in yet.</Alert>
          {canCheckIn ? (
            <Button size="md" loading={busy} onClick={() => checkIn()}>
              Check in and record vitals
            </Button>
          ) : (
            <Text c="dimmed">Ask the front desk to check the patient in.</Text>
          )}
        </Stack>
      )}
    </Drawer>
  );
}
