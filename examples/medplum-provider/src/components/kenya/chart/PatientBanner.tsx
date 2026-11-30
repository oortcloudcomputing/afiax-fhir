// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Avatar, Badge, Button, Group, Paper, Stack, Text, Title, Tooltip } from '@mantine/core';
import { showNotification } from '@mantine/notifications';
import {
  AccessPolicyInteraction,
  accessPolicySupportsInteraction,
  formatDate,
  normalizeErrorString,
} from '@medplum/core';
import type { AllergyIntolerance, DetectedIssue, Patient } from '@medplum/fhirtypes';
import { KenyaVerifyPatientModal } from '@medplum/kenya-react';
import { useMedplum } from '@medplum/react';
import {
  IconActivityHeartbeat,
  IconAlertTriangle,
  IconDoorEnter,
  IconNotes,
  IconStethoscope,
} from '@tabler/icons-react';
import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { isUnverifiedEmergency } from '../../../utils/emergencyIntake';
import {
  allergyName,
  bannerIdentifiers,
  canCreate,
  canRead,
  formatAge,
  isActiveAllergy,
  patientDisplayName,
  patientInitials,
} from '../../../utils/kenyaChart';
import { canTakeNextStep, formatWaitingTime, getTriagePriority, getVisitStage } from '../../../utils/visits';
import { getKenyaStaffRole } from '../kenyaRoleMenu';
import { useKenyaChart } from './KenyaChartContext';

const GenderLabels: Record<string, string> = { male: 'Male', female: 'Female', other: 'Other', unknown: 'Unknown' };

/**
 * The patient banner, always at the top of the chart: who the patient is, their allergies and serious
 * alerts, where they are in today's visit, and the main actions (check in, record vitals).
 * Allergies and alerts show only to roles that may read the clinical record.
 * @param props - The component props.
 * @param props.patient - The patient.
 * @returns The banner.
 */
export function PatientBanner({ patient }: { readonly patient: Patient }): JSX.Element {
  const medplum = useMedplum();
  const chart = useKenyaChart();
  const policy = medplum.getAccessPolicy();
  const showClinical = canRead(policy, 'AllergyIntolerance');
  const canVerify = !policy || accessPolicySupportsInteraction(policy, AccessPolicyInteraction.UPDATE, 'Patient');
  const [verifying, setVerifying] = useState(false);
  // The reason for the visit is the patient's complaint: clinical staff and front desk (who record it) see it, cashiers do not
  const showReason =
    showClinical || !policy || accessPolicySupportsInteraction(policy, AccessPolicyInteraction.UPDATE, 'Encounter');
  const [allergies, setAllergies] = useState<AllergyIntolerance[]>();
  const [alerts, setAlerts] = useState<DetectedIssue[]>([]);
  const [busy, setBusy] = useState(false);
  const ref = `Patient/${patient.id as string}`;
  const version = chart?.version;

  useEffect(() => {
    if (!showClinical) {
      return;
    }
    const options = { cache: 'no-cache' as const };
    medplum
      .searchResources('AllergyIntolerance', { patient: ref, _count: '50' }, options)
      .then((list) => setAllergies(list.filter(isActiveAllergy)))
      .catch(() => setAllergies([]));
    if (canRead(policy, 'DetectedIssue')) {
      medplum
        .searchResources('DetectedIssue', { patient: ref, _count: '20', _sort: '-identified' }, options)
        .then((list) => setAlerts(list.filter((i) => i.severity === 'high' && !i.mitigation?.length)))
        .catch(() => setAlerts([]));
    }
  }, [medplum, policy, ref, showClinical, version]);

  const visit = chart?.openVisit.visit;
  const stage = visit ? getVisitStage(visit.status) : undefined;
  const priority = visit ? getTriagePriority(visit) : undefined;
  const role = getKenyaStaffRole(medplum.getUserConfiguration());
  // The nurse's main action while the patient waits for triage
  const canTriage = !!chart && visit?.status === 'arrived' && !!stage && canTakeNextStep(stage, role);
  // The clinician's main action once triage is done
  const canConsult =
    !!chart &&
    (visit?.status === 'triaged' || visit?.status === 'in-progress') &&
    !!stage &&
    canTakeNextStep(stage, role);
  const age = formatAge(patient.birthDate);
  const facts = [
    patient.gender ? GenderLabels[patient.gender] : undefined,
    age,
    patient.birthDate ? `Born ${formatDate(patient.birthDate)}` : undefined,
  ].filter(Boolean);
  const phone = patient.telecom?.find((t) => t.system === 'phone')?.value;

  const checkIn = async (): Promise<void> => {
    setBusy(true);
    try {
      await chart?.openVisit.checkIn();
      showNotification({ color: 'green', message: 'Checked in: waiting for triage' });
    } catch (err) {
      showNotification({ color: 'red', message: normalizeErrorString(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Paper radius={0} px="md" py="sm" withBorder style={{ borderInline: 0, borderTop: 0 }} data-testid="patient-banner">
      <Group justify="space-between" align="flex-start" wrap="wrap" gap="sm">
        <Group gap="sm" wrap="nowrap" align="flex-start">
          <Avatar color="cyan" radius="xl" size="lg">
            {patientInitials(patient)}
          </Avatar>
          <Stack gap={2}>
            <Title order={3} fz="1.375rem" fw={600}>
              {patientDisplayName(patient)}
            </Title>
            <Text size="sm" c="dimmed">
              {[...facts, phone].filter(Boolean).join(' · ')}
            </Text>
            {bannerIdentifiers(patient).length > 0 && (
              <Text size="sm" c="dimmed">
                {bannerIdentifiers(patient)
                  .map((i) => `${i.label} ${i.value}`)
                  .join(' · ')}
              </Text>
            )}
            <Group gap={6} mt={4}>
              {isUnverifiedEmergency(patient) && (
                <Tooltip label="Registered at an emergency arrival without ID. Verify in the DHA Client Registry once the patient is stable.">
                  <Badge color="red" variant="outline" size="lg">
                    Not DHA verified
                  </Badge>
                </Tooltip>
              )}
              {isUnverifiedEmergency(patient) && canVerify && (
                <Button size="compact-sm" variant="light" color="red" onClick={() => setVerifying(true)}>
                  Verify in DHA
                </Button>
              )}
              {showClinical && allergies && allergies.length > 0 && (
                <Badge color="red" variant="filled" size="lg" leftSection={<IconAlertTriangle size={14} />}>
                  Allergies: {allergies.map(allergyName).join(', ')}
                </Badge>
              )}
              {showClinical && allergies?.length === 0 && (
                <Badge color="gray" variant="light" size="lg">
                  No known allergies
                </Badge>
              )}
              {alerts.length > 0 && (
                <Tooltip
                  label={alerts
                    .map((a) => a.detail ?? a.code?.text)
                    .filter(Boolean)
                    .join(' · ')}
                  multiline
                  w={320}
                >
                  <Badge color="orange" variant="filled" size="lg">
                    {alerts.length} serious alert{alerts.length > 1 ? 's' : ''}
                  </Badge>
                </Tooltip>
              )}
              {priority && (
                <Badge
                  color={priority.color}
                  variant="filled"
                  size="lg"
                  c={priority.color === 'yellow' ? 'dark' : undefined}
                >
                  {priority.label}
                </Badge>
              )}
              {showReason && visit?.reasonCode?.[0]?.text && (
                <Badge color="gray" variant="light" size="lg" tt="none">
                  {visit.reasonCode[0].text}
                </Badge>
              )}
              {stage && visit && (
                <Badge color={stage.color} variant="light" size="lg">
                  {stage.label} · {formatWaitingTime(visit)}
                </Badge>
              )}
            </Group>
          </Stack>
        </Group>

        <Group gap="xs">
          {chart && visit === null && canCreate(policy, 'Encounter') && (
            <Button size="md" leftSection={<IconDoorEnter size={18} />} loading={busy} onClick={() => checkIn()}>
              Check in
            </Button>
          )}
          {canTriage && (
            <Button size="md" color="orange" leftSection={<IconStethoscope size={18} />} onClick={chart.triage}>
              Triage
            </Button>
          )}
          {canConsult && (
            <Button size="md" leftSection={<IconNotes size={18} />} onClick={chart.consult}>
              {visit?.status === 'in-progress' ? 'Consultation' : 'Start consultation'}
            </Button>
          )}
          {chart && canCreate(policy, 'Observation') && (
            <Button
              size="md"
              variant={visit && !canTriage && !canConsult ? 'filled' : 'light'}
              leftSection={<IconActivityHeartbeat size={18} />}
              onClick={chart.recordVitals}
            >
              Record vitals
            </Button>
          )}
        </Group>
      </Group>
      {isUnverifiedEmergency(patient) && (
        <KenyaVerifyPatientModal
          patient={patient}
          opened={verifying}
          onClose={() => setVerifying(false)}
          // The whole chart shows the new name and IDs
          onVerified={() => window.location.reload()}
        />
      )}
    </Paper>
  );
}
