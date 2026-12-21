// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
import type { JSX } from 'react';

interface SectionHeadingProps {
  readonly eyebrow: string;
  readonly title: string;
  readonly description: string;
}

export function SectionHeading(props: SectionHeadingProps): JSX.Element {
  const { eyebrow, title, description } = props;
  return (
    <div className="section-heading">
      <p className="eyebrow">{eyebrow}</p>
      <h2>{title}</h2>
      <p className="section-description">{description}</p>
    </div>
  );
}
