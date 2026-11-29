// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import type { MantineColorsTuple } from '@mantine/core';
import { Button, Card, MantineProvider, createTheme } from '@mantine/core';
import '@mantine/core/styles.css';
import { Notifications } from '@mantine/notifications';
import '@mantine/notifications/styles.css';
import '@mantine/spotlight/styles.css';
import { MedplumClient } from '@medplum/core';
import { MedplumProvider } from '@medplum/react';
import '@medplum/react/styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider, createBrowserRouter } from 'react-router';
import { App } from './App';
import { getConfig } from './config';

// Installable as an app (manifest.webmanifest); the worker caches nothing yet
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('/sw.js').catch(console.error);
}

const medplum = new MedplumClient({
  onUnauthenticated: () => (window.location.href = '/'),
  // The Afiax FHIR server, never Medplum's cloud (MEDPLUM_BASE_URL; see config.ts)
  baseUrl: getConfig().baseUrl,
  clientId: getConfig().clientId,
  cacheTime: 60000,
  autoBatchTime: 100,
});

// Material Design 3 rules in Afiax colours (UX phase 2): Afiax cerulean as the primary colour at a
// shade white text can sit on (WCAG AA), fully rounded buttons, 16 px body text, 48 px touch targets
const afiaxCerulean: MantineColorsTuple = [
  '#e1f8ff',
  '#cdeeff',
  '#9cdbfb',
  '#67c7f6',
  '#3db6f2',
  '#22acf0',
  '#00a9e0',
  '#0093c7',
  '#0083b3',
  '#00719d',
];

const theme = createTheme({
  primaryColor: 'afiax',
  primaryShade: { light: 9, dark: 5 },
  colors: { afiax: afiaxCerulean },
  defaultRadius: 'md',
  headings: {
    sizes: {
      h1: { fontSize: '1.375rem', fontWeight: '500', lineHeight: '1.75rem' },
      h2: { fontSize: '1.375rem', fontWeight: '500', lineHeight: '1.75rem' },
      h3: { fontSize: '1.25rem', fontWeight: '500', lineHeight: '1.75rem' },
      h4: { fontSize: '1.125rem', fontWeight: '500', lineHeight: '1.5rem' },
      h5: { fontSize: '1rem', fontWeight: '600', lineHeight: '1.5rem' },
    },
  },
  fontSizes: {
    xs: '0.75rem',
    sm: '0.875rem',
    md: '1rem',
    lg: '1.125rem',
    xl: '1.375rem',
  },
  components: {
    Button: Button.extend({ defaultProps: { radius: 'xl' } }),
    Card: Card.extend({ defaultProps: { radius: 'md' } }),
  },
});

const router = createBrowserRouter([{ path: '*', element: <App /> }]);

// Links to another app (for example the admin app) leave this app; everything else is routed here
const navigate = (path: string): Promise<void> => {
  if (/^https?:\/\//.test(path) && new URL(path).origin !== window.location.origin) {
    window.location.assign(path);
    return Promise.resolve();
  }
  return router.navigate(path);
};

const container = document.getElementById('root') as HTMLDivElement;
const root = createRoot(container);
root.render(
  <StrictMode>
    <MedplumProvider medplum={medplum} navigate={navigate}>
      <MantineProvider theme={theme}>
        {/* Confirmations as Material snackbars: bottom centre, never in the way */}
        <Notifications position="bottom-center" />
        <RouterProvider router={router} />
      </MantineProvider>
    </MedplumProvider>
  </StrictMode>
);
