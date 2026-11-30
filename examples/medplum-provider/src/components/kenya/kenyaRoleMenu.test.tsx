// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import type { WithId } from '@medplum/core';
import type { Project, UserConfiguration } from '@medplum/fhirtypes';
import { MockClient } from '@medplum/mock';
import { MedplumProvider } from '@medplum/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, test, vi } from 'vitest';
import { App } from '../../App';
import { act, render, screen } from '../../test-utils/render';
import { getKenyaRoleHome, getKenyaRoleMenus, getKenyaStaffRole, upgradeTarget } from './kenyaRoleMenu';

const frontDesk: WithId<UserConfiguration> = {
  resourceType: 'UserConfiguration',
  id: 'front-desk',
  name: 'Kenya: Front desk',
  option: [{ id: 'kenyaStaffRole', valueString: 'front-desk' }],
  menu: [
    {
      title: 'Front desk',
      link: [
        { name: 'Patients', target: '/Patient?_count=20' },
        { name: 'New patient', target: '/onboarding' },
        { name: 'Insurance cover', target: '/Coverage' },
      ],
    },
  ],
};

const kenyaProject: Project = {
  resourceType: 'Project',
  id: 'project-ke',
  setting: [{ name: 'countryPack', valueString: 'kenya' }],
};

describe('Kenya role menus', () => {
  test('builds the menu from a role configuration', () => {
    expect(getKenyaStaffRole(frontDesk)).toBe('front-desk');
    const menus = getKenyaRoleMenus(frontDesk);
    expect(menus?.[0].title).toBe('Front desk');
    expect(menus?.[0].links?.map((l) => [l.label, l.href])).toEqual([
      ['Patients', '/Patient?_count=20&_fields=name,birthDate,gender,identifier,telecom'],
      ['New patient', '/onboarding'],
      ['Insurance cover', '/Coverage'],
    ]);
  });

  test('older configurations get the visit board and list columns', () => {
    expect(upgradeTarget('/Encounter?_sort=-date&status=arrived,triaged,in-progress')).toBe('/kenya/visits');
    expect(upgradeTarget('/Invoice?_sort=-date')).toBe('/Invoice?_sort=-date&_fields=subject,status,date,totalGross');
    expect(upgradeTarget('/Patient?_fields=name')).toBe('/Patient?_fields=name');
    expect(upgradeTarget('/kenya/pharmacy')).toBe('/kenya/pharmacy');
  });

  test('older My tasks and Messages links become one Inbox link', () => {
    const menus = getKenyaRoleMenus({
      resourceType: 'UserConfiguration',
      option: [{ id: 'kenyaStaffRole', valueString: 'clinician' }],
      menu: [
        {
          title: 'Clinical',
          link: [
            { name: 'My tasks', target: '/Task?_sort=-_lastUpdated&status=requested,accepted,in-progress' },
            { name: 'Messages', target: '/Communication?status=in-progress' },
          ],
        },
      ],
    });
    expect(menus?.[0].links?.map((l) => [l.label, l.href])).toEqual([['Inbox', '/kenya/inbox']]);
  });

  test('each role lands on its worklist', () => {
    const home = (role: string): string | undefined =>
      getKenyaRoleHome({ resourceType: 'UserConfiguration', option: [{ id: 'kenyaStaffRole', valueString: role }] });
    expect(home('nurse')).toBe('/kenya/visits');
    expect(home('pharmacy')).toBe('/kenya/pharmacy');
    expect(home('laboratory')).toBe('/kenya/lab');
    expect(home('cashier')).toBe('/kenya/cashier');
    expect(getKenyaRoleHome(undefined)).toBeUndefined();
  });

  test('older cashier configurations get the cashier workspace first', () => {
    const menus = getKenyaRoleMenus({
      resourceType: 'UserConfiguration',
      option: [{ id: 'kenyaStaffRole', valueString: 'cashier' }],
      menu: [{ title: 'Billing', link: [{ name: 'Bills', target: '/Invoice?_sort=-date' }] }],
    });
    expect(menus?.[0].links?.map((l) => l.label)).toEqual(['Cashier', 'Bills']);
    expect(menus?.[0].links?.[0].href).toBe('/kenya/cashier');
  });

  test('older nurse and lab configurations get their workspaces', () => {
    const nurse = getKenyaRoleMenus({
      resourceType: 'UserConfiguration',
      option: [{ id: 'kenyaStaffRole', valueString: 'nurse' }],
      menu: [
        {
          title: 'Nursing',
          link: [
            { name: 'Visits', target: '/kenya/visits' },
            { name: 'Patients', target: '/Patient' },
          ],
        },
      ],
    });
    expect(nurse?.[0].links?.map((l) => l.label)).toEqual(["Today's visits", 'Nurse tasks', 'Patients']);
    const lab = getKenyaRoleMenus({
      resourceType: 'UserConfiguration',
      option: [{ id: 'kenyaStaffRole', valueString: 'laboratory' }],
      menu: [{ title: 'Laboratory', link: [{ name: 'Laboratory queue', target: '/kenya/queue/laboratory' }] }],
    });
    expect(lab?.[0].links?.map((l) => [l.label, l.href])).toEqual([['Laboratory', '/kenya/lab']]);
  });

  test('admin screens link to the admin app, or are left out without its address', () => {
    const admin: UserConfiguration = {
      resourceType: 'UserConfiguration',
      option: [{ id: 'kenyaStaffRole', valueString: 'facility-admin' }],
      menu: [
        { title: 'Clinical', link: [{ name: 'Patients', target: '/Patient' }] },
        { title: 'Admin', link: [{ name: 'Staff and invites', target: '/admin/project' }] },
      ],
    };
    expect(getKenyaRoleMenus(admin, 'https://app.example.org')?.[1].links?.[0].href).toBe(
      'https://app.example.org/admin/project'
    );
    expect(getKenyaRoleMenus(admin, 'https://app.example.org/')?.[1].links?.[0].href).toBe(
      'https://app.example.org/admin/project'
    );
    expect(getKenyaRoleMenus(admin)?.map((m) => m.title)).toEqual(['Clinical']);
  });

  test('no role means the default menu', () => {
    expect(getKenyaRoleMenus(undefined)).toBeUndefined();
    expect(getKenyaRoleMenus({ resourceType: 'UserConfiguration', menu: frontDesk.menu })).toBeUndefined();
  });

  test('the app shows the role menu for a Kenya staff member', async () => {
    const medplum = new MockClient();
    vi.spyOn(medplum, 'getProject').mockReturnValue(kenyaProject);
    vi.spyOn(medplum, 'getUserConfiguration').mockReturnValue(frontDesk);
    await act(async () => {
      render(
        <MemoryRouter initialEntries={['/Coverage']}>
          <MedplumProvider medplum={medplum}>
            <App />
          </MedplumProvider>
        </MemoryRouter>
      );
    });
    expect(await screen.findByText('Insurance cover')).toBeInTheDocument();
    expect(screen.getByText('New patient')).toBeInTheDocument();
    // The default provider menu (Spaces, Integrations) is replaced
    expect(screen.queryByText('Spaces')).not.toBeInTheDocument();
    expect(screen.queryByText('Integrations')).not.toBeInTheDocument();
  });

  test('outside Kenya the default menu stays, even with a role configuration', async () => {
    const medplum = new MockClient();
    vi.spyOn(medplum, 'getUserConfiguration').mockReturnValue(frontDesk);
    await act(async () => {
      render(
        <MemoryRouter initialEntries={['/Coverage']}>
          <MedplumProvider medplum={medplum}>
            <App />
          </MedplumProvider>
        </MemoryRouter>
      );
    });
    expect(await screen.findByText('Spaces')).toBeInTheDocument();
    expect(screen.queryByText('Insurance cover')).not.toBeInTheDocument();
  });

  test('Kenya hides DoseSpot even for a member with a DoseSpot identifier', async () => {
    const medplum = new MockClient();
    vi.spyOn(medplum, 'getProject').mockReturnValue(kenyaProject);
    vi.spyOn(medplum, 'getProjectMembership').mockReturnValue({
      resourceType: 'ProjectMembership',
      project: { reference: 'Project/project-ke' },
      user: { reference: 'User/u1' },
      profile: { reference: 'Practitioner/p1' },
      identifier: [{ system: 'https://dosespot.com/clinician-id', value: '123' }],
    });
    await act(async () => {
      render(
        <MemoryRouter initialEntries={['/Coverage']}>
          <MedplumProvider medplum={medplum}>
            <App />
          </MedplumProvider>
        </MemoryRouter>
      );
    });
    expect(await screen.findByText('Patients')).toBeInTheDocument();
    expect(screen.queryByText('DoseSpot')).not.toBeInTheDocument();
  });
});
