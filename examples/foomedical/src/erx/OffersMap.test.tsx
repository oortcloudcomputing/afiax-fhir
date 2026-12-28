// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
import { MantineProvider } from '@mantine/core';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { MapPin } from './OffersMap';
import { OffersMap } from './OffersMap';
import { vi } from 'vitest';

vi.mock('../config', () => ({ MAP_AVAILABLE: true, MEDPLUM_MAPTILER_KEY: 'test-key' }));

const karen = { lat: -1.3197, lng: 36.7076 };

describe('OffersMap', () => {
  test('shows the patient and a price pin per offer; tapping a pin picks it', async () => {
    const onPick = vi.fn();
    await act(async () => {
      render(
        <MantineProvider>
          <OffersMap
            center={karen}
            pins={[
              { id: 'o1', position: { lat: -1.31, lng: 36.71 }, label: 'KES 590', best: true },
              { id: 'o2', position: { lat: -1.33, lng: 36.7 }, label: 'KES <b>900</b>' },
            ]}
            onPick={onPick}
          />
        </MantineProvider>
      );
    });
    const map = screen.getByTestId('offers-map');
    expect(map.querySelector('.leaflet-tile-pane')).not.toBeNull();
    // MapTiler tiles with the key, and their attribution
    expect(map.querySelector('img.leaflet-tile')?.getAttribute('src')).toContain('api.maptiler.com/maps/streets-v2/');
    expect(map.textContent).toContain('MapTiler');
    // Pins: the best one starred; text from offers is escaped, never HTML
    const best = screen.getByTitle('KES 590');
    expect(best.textContent).toBe('★ KES 590');
    expect(screen.getByTitle('KES <b>900</b>').querySelector('b')).toBeNull();
    fireEvent.click(best);
    expect(onPick).toHaveBeenCalledWith('o1');
  });

  test('keeps the rider marker and glides it, instead of redrawing it', async () => {
    const at = (lat: number): MapPin[] => [{ id: 'rider', position: { lat, lng: 36.71 }, label: 'Rider', rider: true }];
    let rerender: (ui: React.ReactElement) => void = () => undefined;
    await act(async () => {
      rerender = render(
        <MantineProvider>
          <OffersMap center={karen} pins={at(-1.31)} />
        </MantineProvider>
      ).rerender;
    });
    const first = screen.getByTitle('Rider');
    await act(async () => {
      rerender(
        <MantineProvider>
          <OffersMap center={karen} pins={at(-1.315)} />
        </MantineProvider>
      );
    });
    expect(screen.getByTitle('Rider')).toBe(first);
  });
});
