// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Alert, Button, Group, Modal, NativeSelect, Stack, Table, Text, TextInput } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { showNotification } from '@mantine/notifications';
import type { KenyaPatientIdentificationType } from '@medplum/core';
import {
  formatHumanName,
  getKenyaIdentifierError,
  KenyaPatientIdentificationTypes,
  KenyaPatientIdentifierSystems,
  normalizeErrorString,
} from '@medplum/core';
import type { Patient } from '@medplum/fhirtypes';
import { useMedplum } from '@medplum/react';
import type { JSX } from 'react';
import { useState } from 'react';
import type { KenyaRegistryPerson } from './kenya-registry-lookup';
import { applyKenyaRegistryVerification, lookupKenyaClientRegistry } from './kenya-registry-lookup';

export interface KenyaVerifyPatientModalProps {
  readonly patient: Patient;
  readonly opened: boolean;
  readonly onClose: () => void;
  readonly onVerified: (patient: Patient) => void;
}

/**
 * Verifies a patient admitted as an emergency without ID: look them up in the DHA Client Registry,
 * then update this record with the registry's details. When the person is already registered here
 * under another record, nothing is changed and staff are told to ask for the records to be merged.
 * @param props - The component props.
 * @returns The dialog.
 */
export function KenyaVerifyPatientModal(props: KenyaVerifyPatientModalProps): JSX.Element {
  const { patient, opened, onClose, onVerified } = props;
  const medplum = useMedplum();
  const phone = useMediaQuery('(max-width: 600px)');
  const [idType, setIdType] = useState<KenyaPatientIdentificationType>('National ID');
  const [idNumber, setIdNumber] = useState('');
  const [person, setPerson] = useState<KenyaRegistryPerson | null>();
  const [duplicate, setDuplicate] = useState<Patient>();
  const [busy, setBusy] = useState(false);
  const [lookupError, setLookupError] = useState<string>();
  const idError = idNumber.trim() ? getKenyaIdentifierError(idType, idNumber.trim()) : undefined;

  const lookUp = async (): Promise<void> => {
    setBusy(true);
    setPerson(undefined);
    setDuplicate(undefined);
    setLookupError(undefined);
    try {
      const found = await lookupKenyaClientRegistry(medplum, idType, idNumber);
      setPerson(found ?? null);
      if (found) {
        const existing = await medplum.searchResources('Patient', {
          identifier: `${KenyaPatientIdentifierSystems[idType]}|${idNumber.trim()}`,
          _count: '5',
        });
        setDuplicate(existing.find((p) => p.id !== patient.id));
      }
    } catch (err) {
      // Shown in the dialog: e.g. the facility's DHA HIE connection is not set up
      setLookupError(normalizeErrorString(err));
    } finally {
      setBusy(false);
    }
  };

  const update = async (): Promise<void> => {
    if (!person) {
      return;
    }
    setBusy(true);
    try {
      const updated = await medplum.updateResource(applyKenyaRegistryVerification(patient, idType, idNumber, person));
      showNotification({ color: 'green', message: 'Patient verified in the DHA Client Registry' });
      onVerified(updated);
    } catch (err) {
      showNotification({ color: 'red', message: normalizeErrorString(err), autoClose: false });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} fullScreen={phone} title="Verify in the DHA Client Registry" size="lg">
      <Stack gap="md">
        <Text size="sm">
          This patient was checked in as an emergency without ID. Look them up now to replace the temporary details.
        </Text>
        <Group grow align="flex-end">
          <NativeSelect
            label="ID type"
            data={[...KenyaPatientIdentificationTypes]}
            value={idType}
            onChange={(e) => setIdType(e.currentTarget.value as KenyaPatientIdentificationType)}
          />
          <TextInput
            label="ID number"
            value={idNumber}
            error={idError}
            onChange={(e) => setIdNumber(e.currentTarget.value)}
            onKeyDown={(e) => e.key === 'Enter' && !idError && idNumber.trim() && lookUp().catch(console.error)}
          />
        </Group>
        <Button
          variant="light"
          loading={busy && !person}
          disabled={!idNumber.trim() || !!idError}
          onClick={() => lookUp().catch(console.error)}
        >
          Search DHA Registry
        </Button>
        {lookupError && (
          <Alert color="red" title="The DHA Registry could not be searched">
            {lookupError}. The patient stays unverified; try again later or ask the facility administrator to check the
            DHA HIE connection.
          </Alert>
        )}
        {person === null && (
          <Alert color="orange" title="Not found in the DHA Registry">
            Check the ID number. The patient stays unverified until they are found.
          </Alert>
        )}
        {person && duplicate && (
          <Alert color="red" title="Already registered here">
            This person is already registered as{' '}
            {duplicate.name?.[0] ? formatHumanName(duplicate.name[0]) : 'another patient'}. Nothing was changed: ask the
            facility administrator to merge the two records.
          </Alert>
        )}
        {person && !duplicate && (
          <>
            <Table>
              <Table.Tbody>
                <Table.Tr>
                  <Table.Td>Name</Table.Td>
                  <Table.Td fw={600}>
                    {person.givenName} {person.familyName}
                  </Table.Td>
                </Table.Tr>
                <Table.Tr>
                  <Table.Td>Date of birth</Table.Td>
                  <Table.Td>{person.birthDate ?? '—'}</Table.Td>
                </Table.Tr>
                <Table.Tr>
                  <Table.Td>Sex</Table.Td>
                  <Table.Td>{person.gender}</Table.Td>
                </Table.Tr>
              </Table.Tbody>
            </Table>
            <Text size="xs" c="dimmed">
              Updating keeps the temporary name and emergency number on the record, so earlier notes still trace.
            </Text>
            <Button size="md" loading={busy} onClick={() => update().catch(console.error)}>
              Update this patient&apos;s record
            </Button>
          </>
        )}
      </Stack>
    </Modal>
  );
}
