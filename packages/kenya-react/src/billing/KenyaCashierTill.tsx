// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Button, Card, Group, Loader, SegmentedControl, SimpleGrid, Stack, Table, Text } from '@mantine/core';
import { showNotification } from '@mantine/notifications';
import { getReferenceString, normalizeErrorString } from '@medplum/core';
import type { Organization, PaymentNotice } from '@medplum/fhirtypes';
import { useMedplum } from '@medplum/react';
import { IconPrinter, IconRefresh } from '@tabler/icons-react';
import type { JSX } from 'react';
import { useCallback, useEffect, useState } from 'react';
import { money } from '../pharmacy/counter-receipt';
import { printHtml } from '../pharmacy/dispense-label';
import { buildTillSummaryHtml, nairobiDayStart, summariseTill, TillMethods } from './kenya-cashier';

type Scope = 'mine' | 'all';

/**
 * The end-of-day till: today's patient payments by method (cash in the drawer, M-Pesa on the
 * statement, card on the terminal slip), each receipt, and a printable summary for closing.
 * @returns The till view.
 */
export function KenyaCashierTill(): JSX.Element {
  const medplum = useMedplum();
  const profile = medplum.getProfile();
  const profileRef = profile ? getReferenceString(profile) : undefined;
  const [notices, setNotices] = useState<PaymentNotice[]>();
  const [scope, setScope] = useState<Scope>('mine');

  const load = useCallback(() => {
    medplum
      .searchResources('PaymentNotice', { created: `ge${nairobiDayStart()}`, _count: '1000' }, { cache: 'no-cache' })
      .then(setNotices)
      .catch((err) => showNotification({ color: 'red', message: normalizeErrorString(err), autoClose: false }));
  }, [medplum]);
  useEffect(load, [load]);

  async function print(): Promise<void> {
    if (!notices) {
      return;
    }
    const summary = summariseTill(notices, scope === 'mine' ? profileRef : undefined);
    const facilityRef = notices.find((n) => n.provider?.reference)?.provider;
    let facility = facilityRef?.display ?? 'Afiax facility';
    if (facilityRef?.reference?.startsWith('Organization/')) {
      facility =
        ((await medplum.readReference(facilityRef).catch(() => undefined)) as Organization | undefined)?.name ??
        facility;
    }
    const day = new Date().toLocaleDateString('en-KE', { timeZone: 'Africa/Nairobi', dateStyle: 'medium' });
    const cashier = scope === 'mine' && profile ? cashierName(profile) : undefined;
    printHtml(buildTillSummaryHtml(facility, day, summary, cashier));
  }

  if (!notices) {
    return <Loader />;
  }
  const summary = summariseTill(notices, scope === 'mine' ? profileRef : undefined);

  return (
    <Stack gap="md" data-testid="kenya-cashier-till">
      <Group justify="space-between">
        <SegmentedControl
          value={scope}
          onChange={(v) => setScope(v as Scope)}
          data={[
            { value: 'mine', label: 'My till' },
            { value: 'all', label: 'All cashiers' },
          ]}
        />
        <Group gap="xs">
          <Button variant="subtle" leftSection={<IconRefresh size={16} />} onClick={load}>
            Refresh
          </Button>
          <Button leftSection={<IconPrinter size={18} />} onClick={() => print().catch(console.error)}>
            Print till summary
          </Button>
        </Group>
      </Group>
      <SimpleGrid cols={{ base: 2, sm: 4 }}>
        {TillMethods.map((m) => (
          <StatTile
            key={m.code}
            label={`${m.label} (${summary.byMethod[m.code]?.count ?? 0})`}
            value={summary.byMethod[m.code]?.total ?? 0}
          />
        ))}
        <StatTile label={`Total (${summary.receipts.length})`} value={summary.total} strong />
      </SimpleGrid>
      {summary.receipts.length === 0 ? (
        <Text c="dimmed">No payments today{scope === 'mine' ? ' at your till' : ''}.</Text>
      ) : (
        <Table striped>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Time</Table.Th>
              <Table.Th>Receipt</Table.Th>
              <Table.Th>Method</Table.Th>
              <Table.Th ta="right">KES</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {summary.receipts.map((r) => (
              <Table.Tr key={r.id}>
                <Table.Td>
                  {r.created
                    ? new Date(r.created).toLocaleTimeString('en-KE', {
                        timeZone: 'Africa/Nairobi',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : ''}
                </Table.Td>
                <Table.Td>{r.receiptNumber}</Table.Td>
                <Table.Td>
                  {TillMethods.find((m) => m.code === r.method)?.label ?? r.method}
                  {r.transactionRef ? ` ${r.transactionRef}` : ''}
                </Table.Td>
                <Table.Td ta="right">{money(r.amount)}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
    </Stack>
  );
}

function StatTile(props: { readonly label: string; readonly value: number; readonly strong?: boolean }): JSX.Element {
  return (
    <Card withBorder padding="md" bg={props.strong ? 'var(--mantine-primary-color-light)' : undefined}>
      <Text size="sm" c="dimmed">
        {props.label}
      </Text>
      <Text size="xl" fw={700}>
        KES {money(props.value)}
      </Text>
    </Card>
  );
}

function cashierName(profile: { name?: { given?: string[]; family?: string }[] }): string {
  const n = profile.name?.[0];
  return [n?.given?.join(' '), n?.family].filter(Boolean).join(' ');
}
