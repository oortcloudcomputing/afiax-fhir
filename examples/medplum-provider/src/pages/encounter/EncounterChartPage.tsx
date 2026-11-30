// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { getProjectSettingString } from '@medplum/core';
import type { Encounter, Reference } from '@medplum/fhirtypes';
import { useMedplum } from '@medplum/react';
import type { JSX } from 'react';
import { Outlet, useParams } from 'react-router';
import { EncounterChart } from '../../components/encounter/EncounterChart';
import { NonClinicalVisit } from '../../components/encounter/NonClinicalVisit';
import { canReadClinicalRecord } from '../../utils/clinicalAccess';
import { showErrorNotification } from '../../utils/notifications';

export const EncounterChartPage = (): JSX.Element | null => {
  const { encounterId } = useParams();
  const medplum = useMedplum();
  const isKenya = getProjectSettingString(medplum.getProject(), 'countryPack') === 'kenya';

  if (!encounterId) {
    showErrorNotification('Encounter ID not found');
    return null;
  }

  const encounterRef: Reference<Encounter> = {
    reference: `Encounter/${encounterId}`,
  };

  return (
    <>
      {/* Front desk and cashier have no clinical record: they get the visit's money side only */}
      {isKenya && !canReadClinicalRecord(medplum) ? (
        <NonClinicalVisit encounter={encounterRef} />
      ) : (
        <EncounterChart encounter={encounterRef} />
      )}
      <Outlet />
    </>
  );
};
