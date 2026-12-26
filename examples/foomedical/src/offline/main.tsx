// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
//
// Development only (`npm run dev:offline`, never in a build): My Afiax with a made-up patient held in
// memory. It needs no server, account or internet. Changes last until the page reloads.
import { MantineProvider } from '@mantine/core';
import '@mantine/core/styles.css';
import { Notifications } from '@mantine/notifications';
import '@mantine/notifications/styles.css';
import { createAfiaxTheme } from '@medplum/kenya-react/theme';
import '@medplum/kenya-react/theme.css';
import { MedplumProvider } from '@medplum/react';
import '@medplum/react/styles.css';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { App } from '../App';
import { createOfflineClient } from './client';

const medplum = await createOfflineClient();
// Open a page directly with a hash, for example /offline.html#/health-record/vitals
const start = window.location.hash.slice(1) || '/';

createRoot(document.getElementById('root') as HTMLElement).render(
  <MemoryRouter initialEntries={[start]}>
    <MedplumProvider medplum={medplum}>
      <MantineProvider theme={createAfiaxTheme({})}>
        <Notifications />
        <App />
      </MantineProvider>
    </MedplumProvider>
  </MemoryRouter>
);
