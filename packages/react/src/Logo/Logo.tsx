// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import type { JSX } from 'react';
import { getAppName } from '../utils/app';
import { AFIAX_MARK_DATA_URL } from './afiaxMark';

export interface LogoProps {
  readonly size: number;
  readonly fill?: string;
}

export function Logo(props: LogoProps): JSX.Element {
  const appName = getAppName();
  const overrideUrl = import.meta.env.MEDPLUM_LOGO_URL;
  if (overrideUrl) {
    return <img src={overrideUrl} alt={`${appName} logo`} style={{ maxHeight: props.size }} />;
  }
  // Afiax cross mark on a transparent background
  return (
    <img
      src={AFIAX_MARK_DATA_URL}
      alt={`${appName} logo`}
      title={`${appName} Logo`}
      style={{ width: props.size, height: props.size, display: 'block' }}
    />
  );
}
