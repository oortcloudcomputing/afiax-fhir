// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Alert, Button, Group, Text } from '@mantine/core';
import { KenyaPatientWizard } from '@medplum/kenya-react';
import { Document } from '@medplum/react';
import { IconAmbulance } from '@tabler/icons-react';
import type { JSX } from 'react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { EmergencyIntakeModal } from '../../components/kenya/EmergencyIntakeModal';

/**
 * New patient for Kenya facilities: the DHA Client Registry registration wizard, in place of the
 * default intake questionnaire. Opens the new patient's chart when done.
 * @returns The registration page.
 */
export function KenyaRegistrationPage(): JSX.Element {
  const navigate = useNavigate();
  const [emergencyOpen, setEmergencyOpen] = useState(false);
  return (
    <Document>
      <Alert color="red" variant="light" mb="md">
        <Group justify="space-between">
          <Text size="sm">Emergency? Check the patient in now and verify them in the DHA registry later.</Text>
          <Button
            color="red"
            size="xs"
            leftSection={<IconAmbulance size={16} />}
            onClick={() => setEmergencyOpen(true)}
          >
            Emergency arrival
          </Button>
        </Group>
      </Alert>
      <EmergencyIntakeModal
        opened={emergencyOpen}
        onClose={() => setEmergencyOpen(false)}
        onAdmitted={(patient) => navigate(`/Patient/${patient.id}`)?.catch(console.error)}
      />
      <KenyaPatientWizard
        onRegistered={(patient) => {
          navigate(`/Patient/${patient.id}`)?.catch(console.error);
        }}
      />
    </Document>
  );
}
