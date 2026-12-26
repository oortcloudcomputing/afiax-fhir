// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
import type { MantineThemeOverride } from '@mantine/core';
import { createTheme, mergeThemeOverrides } from '@mantine/core';
import { AFIAX_MANTINE_THEME, AFIAX_TOKENS, DESIGN_SYSTEM_VERSION } from './precision.generated';

export { AFIAX_TOKENS, DESIGN_SYSTEM_VERSION };

/**
 * The theme every Afiax FHIR web app uses (ADR-024): the Oortcloud Design System's Precision look in
 * Afiax colours, clinical context (primary buttons in ink; green only for links, tabs and focus).
 *
 * Pass an app's own Material Design 3 rules (sizes, spacing, component behaviour) as `overrides`;
 * they win over the design system's, so never pass colours, fonts or radii here.
 *
 * Import '@medplum/kenya-react/theme.css' after '@mantine/core/styles.css' for the font and tokens.
 * @param overrides - The app's own theme rules: font sizes, heading sizes, component defaults.
 * @returns The Mantine theme.
 */
export function createAfiaxTheme(overrides: MantineThemeOverride = {}): ReturnType<typeof createTheme> {
  return createTheme(mergeThemeOverrides(AFIAX_MANTINE_THEME, overrides));
}
