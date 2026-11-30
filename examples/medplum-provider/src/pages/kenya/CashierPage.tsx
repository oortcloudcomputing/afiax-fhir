// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Tabs } from '@mantine/core';
import { KenyaCashierTill, KenyaCashierToday } from '@medplum/kenya-react';
import { Document } from '@medplum/react';
import type { JSX } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { CashierPath } from '../../components/kenya/kenyaRoleMenu';

/**
 * The cashier workspace (cashiers land here): Today (visits to bill and bills to take payment on,
 * each opening the visit's bill beside the list) and Till (today's payments by method, printed at
 * closing). It reads no clinical record, so the cashier never meets a "Forbidden" page.
 * @returns The page.
 */
export function CashierPage(): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const tab = location.pathname.startsWith(`${CashierPath}/till`) ? 'till' : 'today';
  return (
    <Document>
      <Tabs
        value={tab}
        onChange={(value) => navigate(value === 'till' ? `${CashierPath}/till` : CashierPath)?.catch(console.error)}
        mb="md"
      >
        <Tabs.List>
          <Tabs.Tab value="today">Today</Tabs.Tab>
          <Tabs.Tab value="till">Till</Tabs.Tab>
        </Tabs.List>
      </Tabs>
      {tab === 'today' ? <KenyaCashierToday /> : <KenyaCashierTill />}
    </Document>
  );
}
