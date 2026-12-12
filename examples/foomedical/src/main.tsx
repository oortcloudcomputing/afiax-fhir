// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { MantineProvider } from '@mantine/core';
import '@mantine/core/styles.css';
import { Notifications } from '@mantine/notifications';
import '@mantine/notifications/styles.css';
import { MedplumClient } from '@medplum/core';
import { createAfiaxTheme } from '@medplum/kenya-react/theme';
import { MedplumProvider } from '@medplum/react';
import '@medplum/react/styles.css';
// After the Mantine and Medplum styles: the Afiax font, tokens and focus colour
import '@medplum/kenya-react/theme.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App';
import { MEDPLUM_BASE_URL } from './config';

const medplum = new MedplumClient({
  // The Afiax FHIR server. Set MEDPLUM_BASE_URL to change it (see config.ts).
  baseUrl: MEDPLUM_BASE_URL,
  onUnauthenticated: () => (window.location.href = '/'),
});

// The Afiax look from the Oortcloud Design System (ADR-024: Precision, clinical context); this app
// adds only its own sizes and layout defaults
const theme = createAfiaxTheme({
  fontSizes: {
    xs: '0.6875rem',
    sm: '0.875rem',
    md: '0.875rem',
    lg: '1rem',
    xl: '1.125rem',
  },
  components: {
    Container: {
      defaultProps: {
        size: 1200,
      },
    },
  },
});

const root = createRoot(document.getElementById('root') as HTMLElement);
root.render(
  <StrictMode>
    <BrowserRouter>
      <MedplumProvider medplum={medplum}>
        <MantineProvider theme={theme}>
          <Notifications />
          <App />
        </MantineProvider>
      </MedplumProvider>
    </BrowserRouter>
  </StrictMode>
);
