// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Badge, Button, Card, Drawer, Group, Loader, SegmentedControl, Stack, Text, Title } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { showNotification } from '@mantine/notifications';
import type { MedplumClient, WithId } from '@medplum/core';
import { normalizeErrorString } from '@medplum/core';
import type { ChargeItem, Claim, Coverage, Encounter, Organization, Patient, PaymentNotice } from '@medplum/fhirtypes';
import { useMedplum } from '@medplum/react';
import { IconReceipt, IconRefresh } from '@tabler/icons-react';
import type { JSX } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { formatKenyaAge } from '../common/age';
import type { CashierRow } from './kenya-cashier';
import {
  buildCashierQueue,
  cashierPatientName,
  CashierUnbilledDays,
  KenyaClaimInvoiceSystem,
  nairobiDayStart,
} from './kenya-cashier';
import { KenyaPatientCover } from './KenyaPatientCover';
import { KenyaVisitBilling } from './KenyaVisitBilling';
import { KenyaVisitClaim } from './KenyaVisitClaim';

type Filter = 'all' | 'to-bill' | 'to-pay';

interface QueueData {
  readonly rows: CashierRow[];
  readonly patients: Map<string, Patient>;
}

/** How many references go in one comma-separated (OR) search value, to keep URLs short. */
const Chunk = 40;

async function searchByRefs<T extends ChargeItem | Claim | PaymentNotice | Patient>(
  medplum: MedplumClient,
  resourceType: T['resourceType'],
  param: string,
  values: string[]
): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < values.length; i += Chunk) {
    const found = await medplum.searchResources(
      resourceType,
      { [param]: values.slice(i, i + Chunk).join(','), _count: '1000' },
      { cache: 'no-cache' }
    );
    out.push(...(found as unknown as T[]));
  }
  return out;
}

async function loadQueue(medplum: MedplumClient): Promise<QueueData> {
  const options = { cache: 'no-cache' as const };
  const [charges, invoices] = await Promise.all([
    medplum.searchResources(
      'ChargeItem',
      { 'entered-date': `ge${nairobiDayStart(new Date(), CashierUnbilledDays)}`, _count: '1000' },
      options
    ),
    medplum.searchResources('Invoice', { status: 'issued', _sort: 'date', _count: '500' }, options),
  ]);
  const invoiceRefs = invoices.map((i) => `Invoice/${i.id}`);
  const [notices, claims] = await Promise.all([
    searchByRefs<PaymentNotice>(medplum, 'PaymentNotice', 'request', invoiceRefs),
    searchByRefs<Claim>(
      medplum,
      'Claim',
      'identifier',
      invoiceRefs.map((r) => `${KenyaClaimInvoiceSystem}|${r}`)
    ),
  ]);
  const rows = buildCashierQueue({ charges, invoices, notices, claims });
  const ids = [...new Set(rows.map((r) => r.patientRef).filter((r) => r.startsWith('Patient/')))].map((r) =>
    r.slice(8)
  );
  const patients = await searchByRefs<Patient>(medplum, 'Patient', '_id', ids);
  return { rows, patients: new Map(patients.map((p) => [`Patient/${p.id}`, p])) };
}

/**
 * The cashier's worklist: visits with unbilled charges and bills the patient still owes on. Each
 * row opens the visit's bill in a side panel (cover, bill and payments, SHA claim) without the
 * clinical record, which the cashier role cannot read.
 * @returns The worklist.
 */
export function KenyaCashierToday(): JSX.Element {
  const medplum = useMedplum();
  const [data, setData] = useState<QueueData>();
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<CashierRow>();

  const load = useCallback(() => {
    loadQueue(medplum)
      .then(setData)
      .catch((err) => showNotification({ color: 'red', message: normalizeErrorString(err), autoClose: false }));
  }, [medplum]);
  useEffect(load, [load]);

  if (!data) {
    return <Loader />;
  }
  const count = (kind: Filter): number => data.rows.filter((r) => kind === 'all' || r.kind === kind).length;
  const shown = data.rows.filter((r) => filter === 'all' || r.kind === filter);

  return (
    <Stack gap="md" data-testid="kenya-cashier-today">
      <Group justify="space-between">
        <SegmentedControl
          value={filter}
          onChange={(v) => setFilter(v as Filter)}
          data={[
            { value: 'all', label: `All (${count('all')})` },
            { value: 'to-bill', label: `To bill (${count('to-bill')})` },
            { value: 'to-pay', label: `To pay (${count('to-pay')})` },
          ]}
        />
        <Button variant="subtle" leftSection={<IconRefresh size={16} />} onClick={load}>
          Refresh
        </Button>
      </Group>
      {shown.length === 0 && (
        <Text c="dimmed">
          Nothing waiting. Visits appear here when orders raise charges, and stay until the bill is paid or claimed from
          SHA.
        </Text>
      )}
      {shown.map((row) => (
        <CashierRowCard
          key={`${row.kind}-${row.invoice?.id ?? row.encounterRef}`}
          row={row}
          patient={data.patients.get(row.patientRef)}
          onOpen={() => setOpen(row)}
        />
      ))}
      <CashierVisitDrawer
        row={open}
        patient={open ? data.patients.get(open.patientRef) : undefined}
        onClose={() => {
          setOpen(undefined);
          load();
        }}
      />
    </Stack>
  );
}

function CashierRowCard(props: {
  readonly row: CashierRow;
  readonly patient: Patient | undefined;
  readonly onOpen: () => void;
}): JSX.Element {
  const { row, patient, onOpen } = props;
  const since = row.since
    ? new Date(row.since).toLocaleString('en-KE', {
        timeZone: 'Africa/Nairobi',
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : undefined;
  const toBill = row.kind === 'to-bill';
  return (
    <Card withBorder padding="md" data-testid="cashier-row">
      <Group justify="space-between" wrap="wrap" gap="sm">
        <Stack gap={2}>
          <Group gap="xs">
            <Text fw={600}>{cashierPatientName(patient)}</Text>
            {patient?.birthDate && (
              <Text size="sm" c="dimmed">
                {formatKenyaAge(patient.birthDate)} {patient.gender}
              </Text>
            )}
          </Group>
          <Group gap="xs">
            <Badge color={toBill ? 'orange' : 'blue'} variant="light">
              {toBill ? 'To bill' : 'To pay'}
            </Badge>
            <Text size="sm">
              {toBill
                ? `${row.count} charge(s), KES ${row.amount.toLocaleString()}`
                : `Owes KES ${row.amount.toLocaleString()}${row.claimed ? ` (SHA KES ${row.claimed.toLocaleString()})` : ''}${row.paid ? `, paid KES ${row.paid.toLocaleString()}` : ''}`}
            </Text>
            {row.unpriced > 0 && (
              <Badge color="red" variant="light">
                {row.unpriced} without a price
              </Badge>
            )}
          </Group>
          {since && (
            <Text size="xs" c="dimmed">
              {toBill ? 'Charged' : 'Billed'} {since}
              {row.invoice?.identifier?.[0]?.value ? ` · Bill ${row.invoice.identifier[0].value}` : ''}
            </Text>
          )}
        </Stack>
        <Button size="md" leftSection={<IconReceipt size={18} />} onClick={onOpen}>
          {toBill ? 'Create bill' : 'Take payment'}
        </Button>
      </Group>
    </Card>
  );
}

function CashierVisitDrawer(props: {
  readonly row: CashierRow | undefined;
  readonly patient: Patient | undefined;
  readonly onClose: () => void;
}): JSX.Element {
  const { row, patient, onClose } = props;
  const phone = useMediaQuery('(max-width: 600px)');
  return (
    <Drawer
      opened={!!row}
      onClose={onClose}
      position="right"
      size={phone ? '100%' : 'xl'}
      title={cashierPatientName(patient)}
    >
      {row && patient && (
        <KenyaVisitBillPanel key={row.encounterRef} encounterRef={row.encounterRef} patient={patient} />
      )}
    </Drawer>
  );
}

/**
 * A visit's money side for staff without the clinical record: the patient's cover, the bill and
 * payments, and the SHA claim.
 * @param props - The component props.
 * @param props.encounterRef - The visit ("Encounter/id").
 * @param props.patient - The patient.
 * @returns The panel.
 */
export function KenyaVisitBillPanel(props: { readonly encounterRef: string; readonly patient: Patient }): JSX.Element {
  const { encounterRef, patient } = props;
  const medplum = useMedplum();
  const [encounter, setEncounter] = useState<WithId<Encounter>>();
  const [shaCoverage, setShaCoverage] = useState<Coverage>();
  const [version, setVersion] = useState(0);

  useEffect(() => {
    medplum
      .readReference<Encounter>({ reference: encounterRef })
      .then(setEncounter)
      .catch((err) => showNotification({ color: 'red', message: normalizeErrorString(err), autoClose: false }));
  }, [medplum, encounterRef]);

  const handleCoverChange = useCallback((coverages: Coverage[], sha: Organization | undefined) => {
    setShaCoverage(
      coverages.find(
        (c) => c.status === 'active' && sha && c.payor?.some((p) => p.reference === `Organization/${sha.id}`)
      )
    );
  }, []);

  if (!encounter) {
    return <Loader />;
  }
  return (
    <Stack gap="md">
      <Card withBorder>
        <Title order={5} mb="sm">
          Insurance cover
        </Title>
        <KenyaPatientCover patient={patient} onChange={handleCoverChange} />
      </Card>
      <Card withBorder>
        <Title order={5} mb="sm">
          Bill and payments
        </Title>
        <KenyaVisitBilling encounter={encounter} onChange={() => setVersion((v) => v + 1)} />
      </Card>
      <Card withBorder>
        <Title order={5} mb="sm">
          SHA claim
        </Title>
        <KenyaVisitClaim key={version} patient={patient} encounter={encounter} shaCoverage={shaCoverage} />
      </Card>
    </Stack>
  );
}
