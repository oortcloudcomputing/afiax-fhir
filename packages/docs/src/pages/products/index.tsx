// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
import { Redirect } from '@docusaurus/router';
import type { JSX } from 'react';

export default function Moved(): JSX.Element {
  return <Redirect to="/docs/products" />;
}
