// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { getProjectSettingString, MEDPLUM_VERSION } from '@medplum/core';
import type { UserConfiguration } from '@medplum/fhirtypes';
import type { NavbarMenu } from '@medplum/react';
import { AppShell, IdleSignOut, Loading, Logo, oortcloudAccountUrl, ScrollToTop, useMedplum } from '@medplum/react';
import {
  IconAlertTriangle,
  IconApps,
  IconBrandAsana,
  IconBuilding,
  IconDatabase,
  IconFolder,
  IconForms,
  IconId,
  IconListCheck,
  IconLock,
  IconLockAccess,
  IconMicroscope,
  IconPackages,
  IconReceipt,
  IconReportMedical,
  IconStar,
  IconWebhook,
} from '@tabler/icons-react';
import type { FunctionComponent, JSX } from 'react';
import { Suspense } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { AppRoutes } from './AppRoutes';
import { getIdleTimeoutMs } from './useIdleSignOut';

import './App.css';

export function App(): JSX.Element {
  const medplum = useMedplum();
  const config = medplum.getUserConfiguration();
  const project = medplum.getProject();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  if (medplum.isLoading()) {
    return <Loading />;
  }

  return (
    <AppShell
      logo={<Logo size={24} />}
      pathname={location.pathname}
      searchParams={searchParams}
      version={MEDPLUM_VERSION}
      menus={userConfigToMenu(config, getProjectSettingString(medplum.getProject(), 'countryPack') === 'kenya')}
      displayAddBookmark={!!config?.id}
      announcements={
        project?.superAdmin
          ? [
              {
                message: (
                  <>
                    Warning: logged in as{' '}
                    <Link
                      to="https://www.medplum.com/docs/self-hosting/super-admin-guide"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Medplum Super Admin
                    </Link>
                    .
                  </>
                ),
                color: 'red',
                icon: <IconAlertTriangle size={16} />,
                role: 'alert',
              },
            ]
          : undefined
      }
    >
      <ScrollToTop />
      <Suspense fallback={<Loading />}>
        <AppRoutes />
      </Suspense>
      <IdleSignOut timeoutMs={getIdleTimeoutMs()} />
    </AppShell>
  );
}

function userConfigToMenu(config: UserConfiguration | undefined, isKenya: boolean): NavbarMenu[] {
  const result =
    config?.menu?.map((menu) => ({
      title: menu.title,
      links:
        menu.link?.map((link) => ({
          label: link.name,
          href: link.target,
          icon: getIcon(link.target),
        })) || [],
    })) || [];

  // Department queues: for staff without a Kenya role (set up before roles existed), department
  // roles and the facility admin. A role's own menu already links its queues.
  const role = config?.option?.find((o) => o.id === 'kenyaStaffRole')?.valueString;
  if (isKenya && (!role || role === 'facility-admin')) {
    result.push({
      title: 'Clinical',
      links: [{ label: 'Department queues', href: '/kenya/queue', icon: <IconListCheck /> }],
    });
  }

  // The way back: the Oortcloud account lists every service the organisation has
  if (oortcloudAccountUrl()) {
    result.push({
      title: 'Oortcloud',
      links: [{ label: 'Account and other apps', href: '/oortcloud', icon: <IconApps /> }],
    });
  }

  result.push({
    title: 'Settings',
    links: [
      {
        label: 'Security',
        href: '/security',
        icon: <IconLock />,
      },
    ],
  });

  return result;
}

const resourceTypeToIcon: Record<string, FunctionComponent> = {
  Patient: IconStar,
  Practitioner: IconId,
  Organization: IconBuilding,
  ServiceRequest: IconReceipt,
  DiagnosticReport: IconReportMedical,
  Questionnaire: IconForms,
  Project: IconFolder,
  admin: IconBrandAsana,
  AccessPolicy: IconLockAccess,
  Subscription: IconWebhook,
  batch: IconPackages,
  Observation: IconMicroscope,
};

function getIcon(to: string): JSX.Element | undefined {
  if (to.includes('admin/super/db')) {
    return <IconDatabase />;
  }
  try {
    const resourceType = new URL(to, 'https://app.afiax.africa').pathname.split('/')[1];
    if (resourceType in resourceTypeToIcon) {
      const Icon = resourceTypeToIcon[resourceType];
      return <Icon />;
    }
  } catch (_err) {
    // Ignore
  }
  return undefined;
}
