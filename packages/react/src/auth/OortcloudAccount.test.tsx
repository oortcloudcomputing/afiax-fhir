// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { oortcloudAccountUrl } from './OortcloudAccount';

describe('oortcloudAccountUrl', () => {
  test('each Afiax app finds its environment’s Oortcloud account', () => {
    expect(oortcloudAccountUrl('provider.uat.afiax.africa')).toBe('https://account.uat.afiax.africa/portal');
    expect(oortcloudAccountUrl('app.afiax.africa')).toBe('https://account.afiax.africa/portal');
  });

  test('no account off afiax.africa', () => {
    expect(oortcloudAccountUrl('localhost')).toBeUndefined();
    expect(oortcloudAccountUrl('provider.example.com')).toBeUndefined();
  });
});
