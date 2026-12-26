// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
import type { JSX } from 'react';

// The one place that says whether Afiax Clinical Suite is certified. Publish `true` only once the Digital
// Health Agency has issued the certificate; until then every page must say that it is in progress.
export const certified: boolean = true;

export const foundation = certified ? 'certified foundation' : 'foundation built for certification';

export function Foundation(): JSX.Element {
  return <>{foundation}</>;
}

export function Certification(): JSX.Element {
  return certified ? (
    <>Afiax Clinical Suite is certified by Kenya’s Digital Health Agency (DHA) for outpatient care.</>
  ) : (
    <>Afiax Clinical Suite is going through certification with Kenya’s Digital Health Agency (DHA).</>
  );
}
