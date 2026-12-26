// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
import { createContext, useContext } from 'react';
import type { OpenVisit } from '../../../hooks/useOpenVisit';

export interface KenyaChart {
  readonly openVisit: OpenVisit;
  /** Opens the Record vitals panel. */
  readonly recordVitals: () => void;
  /** Opens the Triage panel (nurse: vitals, reason, priority, send to clinician). */
  readonly triage: () => void;
  /** Opens the Consultation panel (clinician: note, diagnosis, orders, finish visit). */
  readonly consult: () => void;
  /** Changes whenever the chart's records change (vitals saved, visit moved), so pages reload. */
  readonly version: number;
}

export const KenyaChartContext = createContext<KenyaChart | undefined>(undefined);

/**
 * The Kenya patient chart around the current page (undefined outside a Kenya chart).
 * @returns The chart.
 */
export function useKenyaChart(): KenyaChart | undefined {
  return useContext(KenyaChartContext);
}
