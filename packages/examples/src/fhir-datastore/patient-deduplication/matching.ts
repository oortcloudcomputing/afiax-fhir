// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0

// start-block imports
import type { List, RiskAssessment } from '@medplum/fhirtypes';
// end-block imports

const dedupeAssessment: RiskAssessment =
  // start-block dupedPatientAssessment
  {
    resourceType: 'RiskAssessment',
    id: 'baraka-otieno-match-risk-assessment',
    status: 'final',
    subject: {
      reference: 'Patient/baraka-otieno',
    },
    basis: [
      {
        reference: 'Patient/baraka-j-otieno',
      },
    ],
    code: {
      coding: [
        {
          system: 'http://example.org/risk-assessment-type',
          code: 'duplicate-patient',
        },
      ],
    },
    method: {
      coding: [
        {
          system: 'http://example.org/deduplication-method',
          code: 'last-name',
        },
      ],
    },
    prediction: [
      {
        probabilityDecimal: 50,
        qualitativeRisk: {
          text: 'Somewhat likely',
        },
      },
    ],
  };
// end-block dupedPatientAssessment

const doNotMatchList: List =
  // start-block doNotMatch
  {
    resourceType: 'List',
    id: 'baraka-otieno-do-not-match-list',
    status: 'current',
    mode: 'snapshot',
    subject: {
      reference: 'Patient/baraka-otieno',
    },
    entry: [
      {
        item: {
          reference: 'Patient/achieng-otieno',
        },
      },
      {
        item: {
          reference: 'Patient/neema-otieno',
        },
      },
    ],
  };
// end-block doNotMatch

console.log(dedupeAssessment, doNotMatchList);
