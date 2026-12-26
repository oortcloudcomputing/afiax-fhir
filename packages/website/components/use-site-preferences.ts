// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
'use client';

import { useContext } from 'react';

import { SitePreferencesContext } from './site-preferences-context';
import type { SitePreferencesContextValue } from './site-preferences-context';

export function useSitePreferences(): SitePreferencesContextValue {
  const context = useContext(SitePreferencesContext);

  if (!context) {
    throw new Error('useSitePreferences must be used within SitePreferencesProvider');
  }

  return context;
}
