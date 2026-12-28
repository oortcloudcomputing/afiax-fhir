// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

// Paths that belong to the Afiax FHIR server. None of them is a page in My Afiax.
const serverPaths = ['/fhir/', '/auth/', '/oauth2/', '/storage/', '/.well-known/'];

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // Development only: `npm run dev:demo` sends server calls through this dev server, because the shared
  // servers accept browsers only from Afiax's own web addresses. Builds never use this.
  const target = loadEnv(mode, process.cwd(), 'AFIAX_').AFIAX_DEV_PROXY;
  return {
    plugins: [react()],
    envPrefix: ['MEDPLUM_', 'GOOGLE_', 'RECAPTCHA_'],
    server: {
      port: 3000,
      proxy: target ? Object.fromEntries(serverPaths.map((path) => [path, { target, changeOrigin: true }])) : undefined,
    },
  };
});
