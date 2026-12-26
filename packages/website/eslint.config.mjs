// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
import rootConfig from '../../eslint.config.mjs';

export default [{ ignores: ['.next/**', 'next-env.d.ts'] }, ...rootConfig];
