// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
'use client';

import { usePathname } from 'next/navigation';
import type { JSX, ReactNode } from 'react';

export function PageTransition(props: { readonly children: ReactNode }): JSX.Element {
  const { children } = props;
  const pathname = usePathname();

  return (
    <div key={pathname} className="page-transition">
      {children}
    </div>
  );
}
