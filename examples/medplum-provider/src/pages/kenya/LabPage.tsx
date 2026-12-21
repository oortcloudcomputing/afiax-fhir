// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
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
