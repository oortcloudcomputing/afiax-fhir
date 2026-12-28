// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
import semver from 'semver';
import packageJson from '../../package.json' with { type: 'json' };
import manifest from './data/data-version-manifest.json' with { type: 'json' };

/*
 * Afiax went from Medplum 5.1.1 straight to 5.3.1. Medplum asks for a stop at 5.1.45 to run data migrations v49 and
 * v50 (`requiredBefore: 5.2.0`), and refuses to start while one of them is pending. Afiax runs them on 5.3 instead,
 * so a server restarted halfway through must still start. Keep this when merging a new Medplum version, until every
 * Afiax server is past data version 50.
 */
test('A server restarted during the 5.1 to 5.3 data migrations still starts', () => {
  const blocking = Object.entries(manifest)
    .filter(([version]) => Number(version.slice(1)) > 32)
    .filter(([, entry]) => semver.gte(packageJson.version, entry.requiredBefore));
  expect(blocking).toEqual([]);
});
