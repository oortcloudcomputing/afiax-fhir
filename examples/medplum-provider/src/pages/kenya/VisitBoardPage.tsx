// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Alert, Badge, Button, Card, Group, Loader, SegmentedControl, Stack, Table, Text, Title } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { showNotification } from '@mantine/notifications';
import type { WithId } from '@medplum/core';
import {
  AccessPolicyInteraction,
  accessPolicySupportsInteraction,
  calculateAge,
  formatHumanName,
  normalizeErrorString,
} from '@medplum/core';
import type { Bundle, Encounter, Patient } from '@medplum/fhirtypes';
import { Document, useMedplum } from '@medplum/react';
import { IconAmbulance, IconPlayerPlay, IconSearch } from '@tabler/icons-react';
import type { JSX } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { EmergencyIntakeModal } from '../../components/kenya/EmergencyIntakeModal';
import { getKenyaStaffRole, KenyaListFields } from '../../components/kenya/kenyaRoleMenu';
import type { VisitStage } from '../../utils/visits';
import {
  canTakeNextStep,
  compareVisitsForQueue,
  formatWaitingTime,
  getTriagePriority,
  getVisitStage,
  isOnTodaysBoard,
  isStaleVisit,
  moveVisit,
  OpenVisitStatuses,
  VisitStages,
} from '../../utils/visits';

/** Roles that read the clinical record, so a row opens the visit chart (others open the patient). */
const ClinicalRoles = ['nurse', 'clinician', 'laboratory', 'department', 'pharmacy'];
const RefreshMs = 30_000;
const PatientListPath = `/Patient?_count=20&_sort=-_lastUpdated&_fields=${KenyaListFields.Patient}`;

interface VisitRow {
  readonly encounter: WithId<Encounter>;
  readonly patient?: Patient;
  readonly stage: VisitStage;
}

/**
 * Today's visits: every patient in the facility and where they are in the visit (booked, waiting for
 * triage, waiting for clinician, with clinician). The landing page for front desk, nurses and
 * clinicians. Each row offers the next step the signed-in role may take.
 * @returns The visit board page.
 */
export function VisitBoardPage(): JSX.Element {
  const medplum = useMedplum();
  const navigate = useNavigate();
  const role = getKenyaStaffRole(medplum.getUserConfiguration());
  const isPhone = useMediaQuery('(max-width: 48em)');
  const [rows, setRows] = useState<VisitRow[]>();
  const [stale, setStale] = useState<WithId<Encounter>[]>([]);
  const [filter, setFilter] = useState<string>(defaultFilter(role));
  const [busy, setBusy] = useState<string>();
  const [emergencyOpen, setEmergencyOpen] = useState(false);
  const policy = medplum.getAccessPolicy();
  const canRegister = !policy || accessPolicySupportsInteraction(policy, AccessPolicyInteraction.CREATE, 'Patient');

  const load = useCallback(async (): Promise<void> => {
    const bundle = await medplum.search(
      'Encounter',
      { status: OpenVisitStatuses.join(','), _include: 'Encounter:subject', _count: '200', _sort: 'date' },
      { cache: 'no-cache' }
    );
    setRows(toRows(bundle));
    setStale(
      (bundle.entry ?? [])
        .map((e) => e.resource)
        .filter((r): r is WithId<Encounter> => r?.resourceType === 'Encounter' && isStaleVisit(r))
    );
  }, [medplum]);

  // Visits left open from earlier days: whoever may finish visits closes them in one go
  const canCloseStale = !role || role === 'clinician' || role === 'facility-admin';
  const closeStale = async (): Promise<void> => {
    setBusy('stale');
    try {
      for (const encounter of stale) {
        await moveVisit(medplum, encounter, 'finished');
      }
      showNotification({ color: 'green', message: `${stale.length} old visit(s) finished` });
      await load();
    } catch (err) {
      showNotification({ color: 'red', message: normalizeErrorString(err) });
    } finally {
      setBusy(undefined);
    }
  };

  useEffect(() => {
    load().catch((err) => showNotification({ color: 'red', message: normalizeErrorString(err) }));
    const timer = setInterval(() => load().catch(console.error), RefreshMs);
    return () => clearInterval(timer);
  }, [load]);

  const open = (row: VisitRow): void => {
    const patientId = row.patient?.id;
    if (!patientId) {
      return;
    }
    const clinical = !role || ClinicalRoles.includes(role);
    navigate(clinical ? `/Patient/${patientId}/Encounter/${row.encounter.id}` : `/Patient/${patientId}`)?.catch(
      console.error
    );
  };

  // Triage happens in the patient's chart (vitals, reason, priority), not with one click here
  const openTriage = (row: VisitRow): void => {
    if (row.patient?.id) {
      navigate(`/Patient/${row.patient.id}?triage=1`)?.catch(console.error);
    }
  };

  // The consultation (note, diagnosis, orders, finish) opens beside the patient's chart
  const openConsult = (row: VisitRow): void => {
    if (row.patient?.id) {
      navigate(`/Patient/${row.patient.id}?consult=1`)?.catch(console.error);
    }
  };

  const takeNextStep = async (row: VisitRow): Promise<void> => {
    const next = row.stage.next;
    if (!next) {
      return;
    }
    if (row.stage.status === 'arrived') {
      openTriage(row);
      return;
    }
    // Finishing happens in the consultation panel, which checks for a diagnosis first
    if (row.stage.status === 'in-progress') {
      openConsult(row);
      return;
    }
    setBusy(row.encounter.id);
    try {
      await moveVisit(medplum, row.encounter, next.status);
      showNotification({ color: 'green', message: `${patientName(row)}: ${next.label.toLowerCase()} done` });
      await load();
      if (next.status === 'in-progress') {
        openConsult(row);
      }
    } catch (err) {
      showNotification({ color: 'red', message: normalizeErrorString(err) });
    } finally {
      setBusy(undefined);
    }
  };

  const shown = (rows ?? []).filter((r) => filter === 'all' || r.stage.status === filter);
  // The nurse's next patient: emergencies first, then the longest wait
  const nextForTriage = role === 'nurse' ? (rows ?? []).find((r) => r.stage.status === 'arrived') : undefined;
  const counts = new Map(VisitStages.map((s) => [s.status, (rows ?? []).filter((r) => r.stage === s).length]));

  return (
    <Document>
      <Stack gap="md">
        <Group justify="space-between">
          <Title order={2}>Today&apos;s visits</Title>
          <Group gap="xs">
            {nextForTriage && (
              <Button leftSection={<IconPlayerPlay size={16} />} onClick={() => openTriage(nextForTriage)}>
                Next patient: {patientName(nextForTriage)}
              </Button>
            )}
            {canRegister && (
              <Button color="red" leftSection={<IconAmbulance size={16} />} onClick={() => setEmergencyOpen(true)}>
                Emergency arrival
              </Button>
            )}
            <Button
              variant="light"
              leftSection={<IconSearch size={16} />}
              onClick={() => navigate(PatientListPath)?.catch(console.error)}
            >
              Find patient to check in
            </Button>
          </Group>
        </Group>

        <SegmentedControl
          fullWidth={isPhone}
          orientation={isPhone ? 'vertical' : 'horizontal'}
          value={filter}
          onChange={setFilter}
          data={[
            { value: 'all', label: `All (${rows?.length ?? 0})` },
            ...VisitStages.map((s) => ({ value: s.status, label: `${s.label} (${counts.get(s.status) ?? 0})` })),
          ]}
        />

        {stale.length > 0 && (
          <Alert color="orange" variant="light" title={`${stale.length} visit(s) from earlier days are still open`}>
            <Group justify="space-between">
              <Text size="sm">
                They are left off the board. A visit should be finished on the day; these were probably forgotten.
              </Text>
              {canCloseStale && (
                <Button
                  size="xs"
                  variant="light"
                  color="orange"
                  loading={busy === 'stale'}
                  onClick={() => closeStale()}
                >
                  Finish them
                </Button>
              )}
            </Group>
          </Alert>
        )}

        {!rows && <Loader />}
        {rows && shown.length === 0 && (
          <Text c="dimmed">
            No patients here yet. Front desk checks patients in from their record (Find patient → Check in).
          </Text>
        )}

        {isPhone ? (
          <Stack gap="sm">
            {shown.map((row) => (
              <Card key={row.encounter.id} withBorder padding="sm" onClick={() => open(row)}>
                <Group justify="space-between" wrap="nowrap">
                  <Stack gap={2}>
                    <Text fw={600}>{patientName(row)}</Text>
                    <Text size="sm" c="dimmed">
                      {patientDetails(row)}
                    </Text>
                  </Stack>
                  <Stack gap={4} align="flex-end">
                    <PriorityBadge row={row} />
                    <Badge color={row.stage.color}>{row.stage.label}</Badge>
                    <Text size="sm">{formatWaitingTime(row.encounter)}</Text>
                  </Stack>
                </Group>
                <NextStepButton row={row} role={role} busy={busy} onClick={takeNextStep} fullWidth />
              </Card>
            ))}
          </Stack>
        ) : (
          shown.length > 0 && (
            <Table highlightOnHover verticalSpacing="sm">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Patient</Table.Th>
                  <Table.Th>Visit</Table.Th>
                  <Table.Th>Priority</Table.Th>
                  <Table.Th>Stage</Table.Th>
                  <Table.Th>Waiting</Table.Th>
                  <Table.Th />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {shown.map((row) => (
                  <Table.Tr key={row.encounter.id} style={{ cursor: 'pointer' }} onClick={() => open(row)}>
                    <Table.Td>
                      <Text fw={600}>{patientName(row)}</Text>
                      <Text size="sm" c="dimmed">
                        {patientDetails(row)}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">
                        {row.encounter.reasonCode?.[0]?.text ??
                          row.encounter.type?.[0]?.text ??
                          row.encounter.type?.[0]?.coding?.[0]?.display}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <PriorityBadge row={row} />
                    </Table.Td>
                    <Table.Td>
                      <Badge color={row.stage.color}>{row.stage.label}</Badge>
                    </Table.Td>
                    <Table.Td>{formatWaitingTime(row.encounter)}</Table.Td>
                    <Table.Td>
                      <NextStepButton row={row} role={role} busy={busy} onClick={takeNextStep} />
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          )
        )}
      </Stack>
      <EmergencyIntakeModal
        opened={emergencyOpen}
        onClose={() => setEmergencyOpen(false)}
        onAdmitted={(patient) => {
          setEmergencyOpen(false);
          load().catch(console.error);
          // Clinical staff go straight to the patient; front desk stays on the board
          if (!role || ClinicalRoles.includes(role)) {
            navigate(`/Patient/${patient.id}`)?.catch(console.error);
          }
        }}
      />
    </Document>
  );
}

function PriorityBadge({ row }: { readonly row: VisitRow }): JSX.Element | null {
  const priority = getTriagePriority(row.encounter);
  if (!priority) {
    return null;
  }
  return (
    <Badge color={priority.color} variant="filled" c={priority.color === 'yellow' ? 'dark' : undefined}>
      {priority.label}
    </Badge>
  );
}

interface NextStepButtonProps {
  readonly row: VisitRow;
  readonly role: string | undefined;
  readonly busy: string | undefined;
  readonly onClick: (row: VisitRow) => Promise<void>;
  readonly fullWidth?: boolean;
}

function NextStepButton({ row, role, busy, onClick, fullWidth }: NextStepButtonProps): JSX.Element | null {
  if (!row.stage.next || !canTakeNextStep(row.stage, role)) {
    return null;
  }
  return (
    <Button
      size="xs"
      mt={fullWidth ? 'sm' : undefined}
      fullWidth={fullWidth}
      loading={busy === row.encounter.id}
      disabled={!!busy}
      onClick={(e) => {
        e.stopPropagation();
        onClick(row).catch(console.error);
      }}
    >
      {row.stage.next.label}
    </Button>
  );
}

/**
 * Each role starts on the stage it works: nurses on triage, clinicians on their waiting list.
 * @param role - The Kenya staff role code, if any.
 * @returns The stage filter to start on.
 */
function defaultFilter(role: string | undefined): string {
  if (role === 'nurse') {
    return 'arrived';
  }
  if (role === 'clinician') {
    return 'triaged';
  }
  return 'all';
}

function toRows(bundle: Bundle): VisitRow[] {
  const patients = new Map<string, Patient>();
  for (const entry of bundle.entry ?? []) {
    if (entry.resource?.resourceType === 'Patient') {
      patients.set(`Patient/${entry.resource.id as string}`, entry.resource);
    }
  }
  const rows: VisitRow[] = [];
  for (const entry of bundle.entry ?? []) {
    const encounter = entry.resource;
    if (encounter?.resourceType !== 'Encounter' || !isOnTodaysBoard(encounter)) {
      continue;
    }
    const stage = getVisitStage(encounter.status);
    if (stage) {
      const ref = encounter.subject?.reference;
      rows.push({ encounter: encounter as WithId<Encounter>, patient: ref ? patients.get(ref) : undefined, stage });
    }
  }
  return rows.sort((a, b) => compareVisitsForQueue(a.encounter, b.encounter));
}

function patientName(row: VisitRow): string {
  const name = row.patient?.name?.[0];
  return name ? formatHumanName(name) : (row.encounter.subject?.display ?? 'Unknown patient');
}

function patientDetails(row: VisitRow): string {
  const p = row.patient;
  if (!p) {
    return '';
  }
  return [p.gender, p.birthDate ? ageText(p.birthDate) : undefined].filter(Boolean).join(' · ');
}

function ageText(birthDate: string): string {
  const { years, months } = calculateAge(birthDate);
  return years >= 2 ? `${years} y` : `${months} mo`;
}
