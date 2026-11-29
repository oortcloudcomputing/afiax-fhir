// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Group, Paper, Text, UnstyledButton } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import type { NavbarMenu } from '@medplum/react';
import type { JSX } from 'react';
import { cloneElement, isValidElement } from 'react';
import { useLocation, useNavigate } from 'react-router';

/** Material 3: a navigation bar holds 3 to 5 destinations. */
const MaxDestinations = 4;

/**
 * On a phone (Material 3 compact window, under 600 px), the role's first destinations sit in a bar at
 * the bottom of the screen, within thumb reach. The full menu stays in the top menu button.
 * @param props - The component props.
 * @param props.menus - The role's menus.
 * @returns The bar on phones, otherwise nothing.
 */
export function KenyaBottomNav({ menus }: { readonly menus: NavbarMenu[] }): JSX.Element | null {
  const isPhone = useMediaQuery('(max-width: 37.5em)');
  const navigate = useNavigate();
  const location = useLocation();
  if (!isPhone) {
    return null;
  }
  const links = menus
    .flatMap((m) => m.links ?? [])
    .filter((l) => l.href && !/^https?:/.test(l.href))
    .slice(0, MaxDestinations);
  if (links.length < 2) {
    return null;
  }
  return (
    <>
      {/* Keeps the last row of each page above the bar */}
      <div style={{ height: 72 }} />
      <Paper
        component="nav"
        aria-label="Main"
        shadow="md"
        radius={0}
        style={{ position: 'fixed', insetInline: 0, bottom: 0, zIndex: 200, height: 72 }}
      >
        <Group grow gap={0} h="100%">
          {links.map((link) => {
            const path = link.href.split('?')[0];
            const active = location.pathname === path || location.pathname.startsWith(path + '/');
            return (
              <UnstyledButton
                key={link.href}
                onClick={() => navigate(link.href)?.catch(console.error)}
                aria-current={active ? 'page' : undefined}
                style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, minHeight: 48 }}
              >
                <span
                  style={{
                    display: 'flex',
                    padding: '4px 20px',
                    borderRadius: 16,
                    background: active ? 'var(--mantine-primary-color-light)' : undefined,
                  }}
                >
                  {isValidElement<{ size?: number }>(link.icon) ? cloneElement(link.icon, { size: 22 }) : link.icon}
                </span>
                <Text size="xs" fw={active ? 700 : 500} lineClamp={1}>
                  {link.label}
                </Text>
              </UnstyledButton>
            );
          })}
        </Group>
      </Paper>
    </>
  );
}
