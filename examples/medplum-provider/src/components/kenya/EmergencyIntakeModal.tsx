// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Alert, Button, Group, Modal, NumberInput, SegmentedControl, Stack, Text, TextInput } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { showNotification } from '@mantine/notifications';
import { normalizeErrorString } from '@medplum/core';
import type { Encounter, Patient } from '@medplum/fhirtypes';
import { useMedplum } from '@medplum/react';
import { IconAmbulance } from '@tabler/icons-react';
import type { JSX } from 'react';
import { useState } from 'react';
import type { EmergencyIntake } from '../../utils/emergencyIntake';
import { admitEmergency } from '../../utils/emergencyIntake';

export interface EmergencyIntakeModalProps {
  readonly opened: boolean;
  readonly onClose: () => void;
  readonly onAdmitted: (patient: Patient, encounter: Encounter) => void;
}

const empty: EmergencyIntake = { gender: 'unknown' };

/**
 * Emergency arrival: register with what is known and send the patient straight to the clinician as
 * an emergency. No ID and no DHA Client Registry lookup now; verify the patient once stable.
 * @param props - The component props.
 * @returns The dialog.
 */
export function EmergencyIntakeModal(props: EmergencyIntakeModalProps): JSX.Element {
  const { opened, onClose, onAdmitted } = props;
  const medplum = useMedplum();
  const phone = useMediaQuery('(max-width: 600px)');
  const [intake, setIntake] = useState<EmergencyIntake>(empty);
  const [saving, setSaving] = useState(false);
  const set = (patch: Partial<EmergencyIntake>): void => setIntake((i) => ({ ...i, ...patch }));

  const admit = (): void => {
    setSaving(true);
    admitEmergency(medplum, intake)
      .then(({ patient, encounter }) => {
        showNotification({ color: 'red', message: 'Emergency checked in: the clinician sees them first' });
        setIntake(empty);
        onAdmitted(patient, encounter);
      })
      .catch((err) => showNotification({ color: 'red', message: normalizeErrorString(err), autoClose: false }))
      .finally(() => setSaving(false));
  };

  return (
    <Modal opened={opened} onClose={onClose} fullScreen={phone} title="Emergency arrival" size="lg">
      <Stack gap="md">
        <Alert color="red" variant="light" icon={<IconAmbulance size={18} />}>
          Treat first. Fill in only what you know; no ID is needed now. Verify the patient in the DHA Client Registry
          once they are stable.
        </Alert>
        <div>
          <Text size="sm" fw={500} mb={4}>
            Sex
          </Text>
          <SegmentedControl
            fullWidth
            value={intake.gender}
            onChange={(v) => set({ gender: v as EmergencyIntake['gender'] })}
            data={[
              { value: 'female', label: 'Female' },
              { value: 'male', label: 'Male' },
              { value: 'unknown', label: 'Not known' },
            ]}
          />
        </div>
        <NumberInput
          label="Age (estimate)"
          description="Years; 0 for a baby under one"
          min={0}
          max={120}
          value={intake.ageYears ?? ''}
          onChange={(v) => set({ ageYears: typeof v === 'number' ? v : undefined })}
        />
        <Group grow>
          <TextInput
            label="First name (if known)"
            value={intake.given ?? ''}
            onChange={(e) => set({ given: e.currentTarget.value })}
          />
          <TextInput
            label="Last name (if known)"
            value={intake.family ?? ''}
            onChange={(e) => set({ family: e.currentTarget.value })}
          />
        </Group>
        <TextInput
          label="What happened"
          placeholder="e.g. Road traffic accident, unconscious; convulsing child"
          value={intake.reason ?? ''}
          onChange={(e) => set({ reason: e.currentTarget.value })}
        />
        <Group grow>
          <TextInput
            label="Brought in by"
            value={intake.broughtBy ?? ''}
            onChange={(e) => set({ broughtBy: e.currentTarget.value })}
          />
          <TextInput
            label="Their phone"
            inputMode="tel"
            value={intake.broughtByPhone ?? ''}
            onChange={(e) => set({ broughtByPhone: e.currentTarget.value })}
          />
        </Group>
        <Button size="md" color="red" loading={saving} onClick={admit}>
          Check in as emergency
        </Button>
      </Stack>
    </Modal>
  );
}
