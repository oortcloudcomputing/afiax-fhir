// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
//
// Kenya staff-role menus: a member invited with a Kenya staff role has a UserConfiguration whose menu
// is that role's (front desk, nurse, clinician, pharmacy, laboratory, departments, cashier, facility
// admin). The provider app shows that menu instead of its default one. The server's AccessPolicy for
// the role enforces the same scope; the menu only hides what the role cannot use.

import type { UserConfiguration } from '@medplum/fhirtypes';
import type { NavbarMenu } from '@medplum/react';
import {
  IconBuilding,
  IconCalendarEvent,
  IconClipboardCheck,
  IconClipboardList,
  IconFileInvoice,
  IconFlask,
  IconInbox,
  IconLayoutBoard,
  IconListCheck,
  IconMail,
  IconPill,
  IconReceipt,
  IconSettings,
  IconShieldCheck,
  IconStethoscope,
  IconUserPlus,
  IconUsers,
} from '@tabler/icons-react';
import type { JSX } from 'react';

/** UserConfiguration.option id carrying the Kenya staff role code (set by the server's role templates). */
export const KenyaStaffRoleOption = 'kenyaStaffRole';

/**
 * Returns the Kenya staff role code from a user configuration.
 * @param config - The signed-in user's configuration.
 * @returns The role code, or undefined if the user has no Kenya staff role.
 */
export function getKenyaStaffRole(config: UserConfiguration | undefined): string | undefined {
  return config?.option?.find((o) => o.id === KenyaStaffRoleOption)?.valueString;
}

/**
 * Builds the navigation for a member with a Kenya staff role. Admin-only screens (`/admin/...`) live
 * in the admin app, so those links point there; without an admin app address they are left out.
 * @param config - The signed-in user's configuration.
 * @param adminAppUrl - The admin app's address (MEDPLUM_ADMIN_APP_URL).
 * @returns The role's menus, or undefined when the user has no Kenya staff role (use the default menu).
 */
export function getKenyaRoleMenus(
  config: UserConfiguration | undefined,
  adminAppUrl?: string
): NavbarMenu[] | undefined {
  if (!getKenyaStaffRole(config) || !config?.menu?.length) {
    return undefined;
  }
  // Configurations saved before a role's workspace existed get its link in their first menu
  const workspace = RoleWorkspaceLinks[getKenyaStaffRole(config) ?? ''];
  const menus =
    workspace && !config.menu.some((m) => m.link?.some((l) => upgradeTarget(l.target ?? '') === workspace.target))
      ? config.menu.map((m, i) => {
          if (i !== 0) {
            return m;
          }
          const links = [...(m.link ?? [])];
          links.splice(workspace.index, 0, { name: workspace.name, target: workspace.target });
          return { ...m, link: links };
        })
      : config.menu;
  return menus
    .map((menu) => ({
      title: menu.title,
      links: (menu.link ?? [])
        .flatMap((link) => {
          const target = upgradeTarget(link.target ?? '');
          const href = resolveTarget(target, adminAppUrl);
          const label = FixedLabels[target] ?? link.name;
          return href ? [{ label, href, icon: getIcon(target) }] : [];
        })
        // Older configurations had both My tasks and Messages, which both become the inbox
        .filter((link, i, links) => links.findIndex((l) => l.href === link.href) === i),
    }))
    .filter((menu) => menu.links.length > 0);
}

/** Today's visit board (check-in → triage → clinician). */
export const VisitBoardPath = '/kenya/visits';

/** The staff inbox: results of my orders, messages to me and my tasks. */
export const InboxPath = '/kenya/inbox';

/** The cashier workspace: visits to bill, bills to take payment on, and the till. */
export const CashierPath = '/kenya/cashier';

/** The laboratory workspace: specimens to collect, results to enter, results released today. */
export const LabPath = '/kenya/lab';

/** The nurse task list: triage, repeat vitals, doses to give and clinician requests, overdue first. */
export const NurseTasksPath = '/kenya/nursing';

/** The patient list: photo, IDs, today's visit, alerts and what is new for me. */
export const PatientListPath = '/kenya/patients';

/** The tracking board: everyone in the building, time at stage against target, orders by department. */
export const TrackingBoardPath = '/kenya/tracking';

/** Each role's workspace link and where it sits in the first menu. */
const RoleWorkspaceLinks: Record<string, { name: string; target: string; index: number }> = {
  cashier: { name: 'Cashier', target: CashierPath, index: 0 },
  laboratory: { name: 'Laboratory', target: LabPath, index: 0 },
  nurse: { name: 'Nurse tasks', target: NurseTasksPath, index: 1 },
};

/** Labels that do not depend on how an older configuration named the link. */
const FixedLabels: Record<string, string> = {
  [VisitBoardPath]: "Today's visits",
  [InboxPath]: 'Inbox',
  [CashierPath]: 'Cashier',
  [LabPath]: 'Laboratory',
  [NurseTasksPath]: 'Nurse tasks',
  [TrackingBoardPath]: 'Tracking board',
  [PatientListPath]: 'Patients',
};

/** The columns a staff list shows when its menu link names none (otherwise only ID and Last updated show). */
export const KenyaListFields: Record<string, string> = {
  Patient: 'name,birthDate,gender,identifier,telecom',
  Invoice: 'subject,status,date,totalGross',
  Claim: 'patient,status,created,insurer,total',
  Coverage: 'beneficiary,status,payor,period',
};

/** Where each Kenya staff role lands after sign-in: the worklist it works from. */
const KenyaRoleHomes: Record<string, string> = {
  'front-desk': VisitBoardPath,
  nurse: VisitBoardPath,
  clinician: VisitBoardPath,
  'facility-admin': VisitBoardPath,
  pharmacy: '/kenya/pharmacy',
  laboratory: LabPath,
  department: '/kenya/queue/radiology',
  cashier: CashierPath,
};

/**
 * Returns the landing page for a Kenya staff role.
 * @param config - The signed-in user's configuration.
 * @returns The role's home page, or undefined when the user has no Kenya staff role.
 */
export function getKenyaRoleHome(config: UserConfiguration | undefined): string | undefined {
  const role = getKenyaStaffRole(config);
  return role ? KenyaRoleHomes[role] : undefined;
}

/**
 * Brings menu targets saved in older role configurations up to date: the open-visits search becomes
 * the visit board, and search lists without columns get the role's columns.
 * @param target - The menu link target.
 * @returns The target to link to.
 */
export function upgradeTarget(target: string): string {
  // The plain patient search list became the patient list
  if (target.startsWith('/Patient?')) {
    return PatientListPath;
  }
  if (target === '/kenya/queue/laboratory') {
    return LabPath;
  }
  if (target.startsWith('/Encounter?') && target.includes('status=arrived')) {
    return VisitBoardPath;
  }
  if (
    (target.startsWith('/Task?') && target.includes('status=requested')) ||
    target === '/Communication?status=in-progress'
  ) {
    return InboxPath;
  }
  const match = /^\/([A-Za-z]+)\?(.*)$/.exec(target);
  const fields = match ? KenyaListFields[match[1]] : undefined;
  if (!match || !fields || new URLSearchParams(match[2]).has('_fields')) {
    return target;
  }
  return `${target}&_fields=${fields}`;
}

function resolveTarget(target: string, adminAppUrl: string | undefined): string | undefined {
  if (!target.startsWith('/admin/')) {
    return target;
  }
  return adminAppUrl
    ? new URL(target.slice(1), adminAppUrl.endsWith('/') ? adminAppUrl : adminAppUrl + '/').href
    : undefined;
}

function getIcon(target: string): JSX.Element {
  if (target === VisitBoardPath) {
    return <IconListCheck />;
  }
  if (target === InboxPath) {
    return <IconInbox />;
  }
  if (target === CashierPath) {
    return <IconReceipt />;
  }
  if (target === LabPath) {
    return <IconFlask />;
  }
  if (target === NurseTasksPath) {
    return <IconClipboardList />;
  }
  if (target === TrackingBoardPath) {
    return <IconLayoutBoard />;
  }
  if (target.startsWith('/kenya/pharmacy')) {
    return <IconPill />;
  }
  if (target.startsWith('/kenya/queue')) {
    return <IconListCheck />;
  }
  if (target.startsWith('/onboarding')) {
    return <IconUserPlus />;
  }
  if (target === PatientListPath || target.startsWith('/Patient')) {
    return <IconUsers />;
  }
  if (target.startsWith('/Encounter')) {
    return <IconStethoscope />;
  }
  if (target.startsWith('/schedule')) {
    return <IconCalendarEvent />;
  }
  if (target.startsWith('/Task')) {
    return <IconClipboardCheck />;
  }
  if (target.startsWith('/Communication')) {
    return <IconMail />;
  }
  if (target.startsWith('/Coverage')) {
    return <IconShieldCheck />;
  }
  if (target.startsWith('/Invoice')) {
    return <IconReceipt />;
  }
  if (target.startsWith('/Claim')) {
    return <IconFileInvoice />;
  }
  if (target.startsWith('/admin/project')) {
    return <IconBuilding />;
  }
  return <IconSettings />;
}
