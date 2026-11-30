// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
//
// The tracking board (UX phase 3, after Epic's track board and Oracle FirstNet's tracking shell): every
// patient in the building on one screen, with how long they have waited at their stage against a
// target, their total time in the facility, who is seeing them, and where their orders are in each
// department (lab, radiology, pharmacy...). Built from open visits and their order Tasks only, so it
// shows no clinical detail beyond the reason for the visit.

import type { MedplumClient, WithId } from '@medplum/core';
import { KenyaDepartments, KenyaDepartmentSystem } from '@medplum/core';
import type { Encounter, Patient, Task } from '@medplum/fhirtypes';
import type { VisitStage } from './visits';
import { compareVisitsForQueue, getVisitStage, loadTodaysVisits } from './visits';

/** Target minutes at each stage; past it the time turns amber, past twice it red. */
export const StageTargetMinutes: Record<string, number> = { arrived: 15, triaged: 30, 'in-progress': 45 };

export type WaitLevel = 'ok' | 'warn' | 'over';

export interface DepartmentOrders {
  readonly code: string;
  readonly label: string;
  readonly total: number;
  readonly done: number;
  /** Accepted or in progress (specimen taken, being prepared). */
  readonly started: number;
}

export interface TrackingRow {
  readonly encounter: WithId<Encounter>;
  readonly patient?: Patient;
  readonly stage: VisitStage;
  /** Minutes at the current stage. */
  readonly stageMinutes: number;
  /** Minutes since check-in (0 for a booked visit not yet here). */
  readonly totalMinutes: number;
  readonly level: WaitLevel;
  readonly clinician?: string;
  readonly orders: DepartmentOrders[];
}

export interface StageSummary {
  readonly stage: VisitStage;
  readonly count: number;
  readonly longestMinutes: number;
  readonly over: number;
}

function minutesSince(iso: string | undefined, now: Date): number {
  return iso ? Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 60000)) : 0;
}

/**
 * Whether a wait is within target, past it, or past twice it.
 * @param status - The visit status.
 * @param minutes - Minutes at that stage.
 * @returns The level.
 */
export function getWaitLevel(status: string, minutes: number): WaitLevel {
  const target = StageTargetMinutes[status];
  if (!target || minutes < target) {
    return 'ok';
  }
  return minutes < target * 2 ? 'warn' : 'over';
}

/**
 * Minutes as a short clock, e.g. "8m" or "1h05".
 * @param minutes - The minutes.
 * @returns The text.
 */
export function formatMinutes(minutes: number): string {
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * Initials for the wall display, so a screen in a waiting area does not show full names.
 * @param patient - The patient.
 * @returns E.g. "A. O." for Akinyi Odhiambo.
 */
export function patientInitials(patient: Patient | undefined): string {
  const name = patient?.name?.[0];
  const parts = [...(name?.given ?? []).slice(0, 1), name?.family].filter((p): p is string => !!p);
  return parts.map((p) => `${p[0].toUpperCase()}.`).join(' ') || '—';
}

function departmentOf(task: Task): string | undefined {
  return task.performerType?.flatMap((c) => c.coding ?? []).find((c) => c.system === KenyaDepartmentSystem)?.code;
}

/**
 * Summarises a visit's order Tasks by department.
 * @param tasks - The visit's order Tasks.
 * @returns One entry per department, in the order departments are listed.
 */
export function summariseOrders(tasks: Task[]): DepartmentOrders[] {
  const out: DepartmentOrders[] = [];
  for (const [code, label] of Object.entries(KenyaDepartments)) {
    const mine = tasks.filter(
      (t) => departmentOf(t) === code && t.status !== 'cancelled' && t.status !== 'entered-in-error'
    );
    if (mine.length > 0) {
      out.push({
        code,
        label,
        total: mine.length,
        done: mine.filter((t) => t.status === 'completed').length,
        started: mine.filter((t) => t.status === 'accepted' || t.status === 'in-progress').length,
      });
    }
  }
  return out;
}

export interface TrackingInput {
  readonly encounters: WithId<Encounter>[];
  readonly patients: Map<string, Patient>;
  readonly tasks: Task[];
  readonly now: Date;
}

/**
 * Builds the board rows: emergencies first, then the longest wait.
 * @param input - Open visits, their patients and order Tasks, and the time now.
 * @returns The rows.
 */
export function buildTrackingRows(input: TrackingInput): TrackingRow[] {
  const rows: TrackingRow[] = [];
  for (const encounter of [...input.encounters].sort(compareVisitsForQueue)) {
    const stage = getVisitStage(encounter.status);
    if (!stage) {
      continue;
    }
    const history = encounter.statusHistory ?? [];
    const stageStart =
      [...history].reverse().find((h) => h.status === encounter.status)?.period.start ?? encounter.period?.start;
    const arrived = history.find((h) => h.status === 'arrived')?.period.start ?? encounter.period?.start;
    const stageMinutes = minutesSince(stageStart, input.now);
    const ref = `Encounter/${encounter.id}`;
    const clinician = encounter.participant?.find((p) => p.individual?.display)?.individual?.display;
    rows.push({
      encounter,
      patient: encounter.subject?.reference ? input.patients.get(encounter.subject.reference) : undefined,
      stage,
      stageMinutes,
      totalMinutes: encounter.status === 'planned' ? 0 : minutesSince(arrived, input.now),
      level: getWaitLevel(encounter.status, stageMinutes),
      clinician,
      orders: summariseOrders(input.tasks.filter((t) => t.encounter?.reference === ref)),
    });
  }
  return rows;
}

/**
 * Counts per stage, the longest wait and how many are past target.
 * @param rows - The board rows.
 * @param stages - The stages to summarise.
 * @returns One summary per stage.
 */
export function summariseStages(rows: TrackingRow[], stages: readonly VisitStage[]): StageSummary[] {
  return stages.map((stage) => {
    const at = rows.filter((r) => r.stage.status === stage.status);
    return {
      stage,
      count: at.length,
      longestMinutes: Math.max(0, ...at.map((r) => r.stageMinutes)),
      over: at.filter((r) => r.level !== 'ok').length,
    };
  });
}

const Chunk = 40;

/**
 * Loads the board.
 * @param medplum - The client.
 * @param now - The time now.
 * @returns The rows.
 */
export async function loadTrackingRows(medplum: MedplumClient, now = new Date()): Promise<TrackingRow[]> {
  const { encounters, patients } = await loadTodaysVisits(medplum, now);
  const refs = encounters.filter((e) => e.status !== 'planned').map((e) => `Encounter/${e.id}`);
  const tasks: Task[] = [];
  for (let i = 0; i < refs.length; i += Chunk) {
    const found = await medplum
      .searchResources(
        'Task',
        { encounter: refs.slice(i, i + Chunk).join(','), code: 'fulfill', _count: '1000' },
        {
          cache: 'no-cache',
        }
      )
      .catch(() => []);
    tasks.push(...found);
  }
  return buildTrackingRows({ encounters, patients, tasks, now });
}
