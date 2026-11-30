// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Chip, Group, NavLink, ScrollArea, Stack, Text } from '@mantine/core';
import {
  IconActivityHeartbeat,
  IconCalendarEvent,
  IconClipboardList,
  IconFileText,
  IconFlask,
  IconHistory,
  IconId,
  IconLayoutDashboard,
  IconListCheck,
  IconMessage,
  IconPencil,
  IconPill,
  IconDownload,
  IconVaccine,
} from '@tabler/icons-react';
import type { JSX } from 'react';
import type { PatientPageTabInfo } from '../../../pages/patient/PatientPage.utils';
import { KenyaChartSections } from '../../../pages/patient/PatientPage.utils';

const Icons: Record<string, JSX.Element> = {
  summary: <IconLayoutDashboard size={20} />,
  encounter: <IconCalendarEvent size={20} />,
  vitals: <IconActivityHeartbeat size={20} />,
  meds: <IconPill size={20} />,
  labs: <IconFlask size={20} />,
  'kenya-immunizations': <IconVaccine size={20} />,
  documentreference: <IconFileText size={20} />,
  careplan: <IconClipboardList size={20} />,
  tasks: <IconListCheck size={20} />,
  message: <IconMessage size={20} />,
  'kenya-national': <IconId size={20} />,
  timeline: <IconHistory size={20} />,
  edit: <IconPencil size={20} />,
  export: <IconDownload size={20} />,
};

export interface ChartMenuProps {
  readonly tabs: PatientPageTabInfo[];
  readonly currentTab: string;
  readonly onSelect: (tabId: string) => void;
  /** Phone width: a row of chips under the banner instead of the left menu. */
  readonly compact?: boolean;
}

/**
 * The chart's menu: a labelled left menu on tablets and desktops, a scrolling row of chips on phones
 * (Material 3 navigation for each window size). Only pages the role may open are listed.
 * @param props - The component props.
 * @param props.tabs - The chart pages the user may open.
 * @param props.currentTab - The page shown now.
 * @param props.onSelect - Opens a page.
 * @param props.compact - Chip row for phones.
 * @returns The menu.
 */
export function ChartMenu({ tabs, currentTab, onSelect, compact }: ChartMenuProps): JSX.Element {
  if (compact) {
    return (
      <ScrollArea type="never" px="md" py="xs">
        <Chip.Group multiple={false} value={currentTab} onChange={(v) => onSelect(v)}>
          <Group gap="xs" wrap="nowrap">
            {tabs.map((t) => (
              <Chip key={t.id} value={t.id} size="md" variant="light">
                {t.label}
              </Chip>
            ))}
          </Group>
        </Chip.Group>
      </ScrollArea>
    );
  }
  return (
    <Stack gap="md" p="xs" component="nav" aria-label="Patient chart">
      {KenyaChartSections.map((section) => {
        const items = section.ids.flatMap((id) => tabs.filter((t) => t.id === id));
        if (items.length === 0) {
          return null;
        }
        return (
          <Stack key={section.title} gap={2}>
            <Text size="xs" fw={600} c="dimmed" tt="uppercase" px="sm">
              {section.title}
            </Text>
            {items.map((t) => (
              <NavLink
                key={t.id}
                label={t.label}
                leftSection={Icons[t.id]}
                active={t.id === currentTab}
                onClick={() => onSelect(t.id)}
                variant="light"
                style={{ borderRadius: 'var(--mantine-radius-xl)', minHeight: 48 }}
              />
            ))}
          </Stack>
        );
      })}
    </Stack>
  );
}
