// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { MantineProvider } from '@mantine/core';
import '@mantine/core/styles.css';
import { Notifications } from '@mantine/notifications';
import '@mantine/notifications/styles.css';
import '@mantine/spotlight/styles.css';
import { MedplumClient } from '@medplum/core';
import { createAfiaxTheme } from '@medplum/kenya-react';
import { MedplumProvider } from '@medplum/react';
import '@medplum/react/styles.css';
// After the Mantine and Medplum styles: the Afiax font, tokens and focus colour
import '@medplum/kenya-react/theme.css';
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

// The Afiax look comes from the Oortcloud Design System (ADR-024: Precision, clinical context, so
// primary buttons are ink and green marks only links, tabs and focus). This app adds Material Design 3
// behaviour and sizes only: 16 px body text, M3 heading scale; never colours, fonts or corner radii.
const theme = createAfiaxTheme({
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
