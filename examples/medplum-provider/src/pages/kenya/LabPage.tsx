// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Title } from '@mantine/core';
import { KenyaLabWorkspace } from '@medplum/kenya-react';
import { Document } from '@medplum/react';
import type { JSX } from 'react';

/**
 * The laboratory workspace (lab staff land here): collect specimens, enter and release results.
 * @returns The page.
 */
export function LabPage(): JSX.Element {
  return (
    <Document>
      <Title order={2} mb="md">
        Laboratory
      </Title>
      <KenyaLabWorkspace />
    </Document>
  );
}
