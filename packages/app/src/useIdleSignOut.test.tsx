// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
import { getConfig } from './config';
import { DEFAULT_IDLE_TIMEOUT_MINUTES, getIdleTimeoutMs } from './useIdleSignOut';
import type { Mock } from 'vitest';
import { vi } from 'vitest';

vi.mock('./config', () => ({ getConfig: vi.fn(() => ({})) }));

describe('getIdleTimeoutMs', () => {
  test('Defaults to 15 minutes', () => {
    (getConfig as Mock).mockReturnValue({});
    expect(getIdleTimeoutMs()).toBe(DEFAULT_IDLE_TIMEOUT_MINUTES * 60_000);
    expect(DEFAULT_IDLE_TIMEOUT_MINUTES).toBe(15);
  });

  test('Reads the configured minutes; 0 switches it off', () => {
    (getConfig as Mock).mockReturnValue({ idleTimeoutMinutes: '30' });
    expect(getIdleTimeoutMs()).toBe(30 * 60_000);
    (getConfig as Mock).mockReturnValue({ idleTimeoutMinutes: 0 });
    expect(getIdleTimeoutMs()).toBe(0);
  });

  test('Ignores a value that is not a number', () => {
    (getConfig as Mock).mockReturnValue({ idleTimeoutMinutes: 'soon' });
    expect(getIdleTimeoutMs()).toBe(DEFAULT_IDLE_TIMEOUT_MINUTES * 60_000);
  });
});
