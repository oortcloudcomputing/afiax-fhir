// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { Loader, Modal, ScrollArea } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { getProjectSettingString, getReferenceString, isOk } from '@medplum/core';
import type { OperationOutcome } from '@medplum/fhirtypes';
import { Document, OperationOutcomeAlert, getDefaultSections, PatientSummary, useMedplum } from '@medplum/react';
import type { JSX } from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Location } from 'react-router';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { ChartMenu } from '../../components/kenya/chart/ChartMenu';
import { ConsultDrawer } from '../../components/kenya/chart/ConsultDrawer';
import { KenyaChartContext } from '../../components/kenya/chart/KenyaChartContext';
import { PatientBanner } from '../../components/kenya/chart/PatientBanner';
import { RecordVitalsDrawer } from '../../components/kenya/chart/RecordVitalsDrawer';
import { TriageDrawer } from '../../components/kenya/chart/TriageDrawer';
import { getDoseSpotSections } from '../../components/pharmacy/pharmacySections';
import { useOpenVisit } from '../../hooks/useOpenVisit';
import { usePatient } from '../../hooks/usePatient';
import { canReadClinicalRecord } from '../../utils/clinicalAccess';
import { canCreate } from '../../utils/kenyaChart';
import { OrderLabsPage } from '../labs/OrderLabsPage';
import classes from './PatientPage.module.css';
import type { PatientPageTabInfo } from './PatientPage.utils';
import { formatPatientPageTabUrl, getPatientPageTabs } from './PatientPage.utils';
import { PatientTabsNavigation } from './PatientTabsNavigation';

function getTabFromLocation(location: Location, tabs: PatientPageTabInfo[]): PatientPageTabInfo | undefined {
  const tabId = location.pathname.split('/')[3] ?? '';
  const tab = tabId
    ? tabs.find((t) => t.id === tabId || t.url.toLowerCase().startsWith(tabId.toLowerCase()))
    : undefined;
  return tab;
}

export function PatientPage(): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const medplum = useMedplum();
  const membership = medplum.getProjectMembership();
  const [outcome, setOutcome] = useState<OperationOutcome>();
  const patient = usePatient({ setOutcome });
  const [isLabsModalOpen, setIsLabsModalOpen] = useState(false);
  // Kenya chart (UX phase 2): banner, left menu, Record vitals panel
  const openVisit = useOpenVisit(patient);
  // The nurse task list's Repeat vitals opens the chart with ?vitals=1
  // Clinical panels open from links only for staff who can read the clinical record
  const clinical = canReadClinicalRecord(medplum);
  const [vitalsOpen, setVitalsOpen] = useState(
    () => clinical && new URLSearchParams(location.search).get('vitals') === '1'
  );
  // The visit board's Triage button opens the chart with ?triage=1
  const [triageOpen, setTriageOpen] = useState(
    () => clinical && new URLSearchParams(location.search).get('triage') === '1'
  );
  // and its Start consultation button with ?consult=1
  const [consultOpen, setConsultOpen] = useState(
    () => clinical && new URLSearchParams(location.search).get('consult') === '1'
  );
  const [chartVersion, setChartVersion] = useState(0);
  const isPhone = useMediaQuery('(max-width: 37.5em)');
  const isKenya = getProjectSettingString(medplum.getProject(), 'countryPack') === 'kenya';
  const sections = useMemo(
    () => (isKenya ? getDefaultSections : getDoseSpotSections)(() => setIsLabsModalOpen(true)),
    [isKenya]
  );
  const kenyaChart = useMemo(
    () => ({
      openVisit,
      recordVitals: () => setVitalsOpen(true),
      triage: () => setTriageOpen(true),
      consult: () => setConsultOpen(true),
      version: chartVersion,
    }),
    [openVisit, chartVersion]
  );
  const tabs = getPatientPageTabs(membership, isKenya, medplum.getAccessPolicy());
  const [currentTab, setCurrentTab] = useState<string>(() => {
    return (getTabFromLocation(location, tabs) ?? tabs[0]).id;
  });

  /**
   * Handles a tab change event.
   * @param newTabName - The new tab name.
   */
  const onTabChange = useCallback(
    (newTabName: string | null): void => {
      if (!patient?.id) {
        console.error('Not within a patient context');
        return;
      }
      const tab = newTabName ? tabs.find((t) => t.id === newTabName) : tabs[0];
      if (tab) {
        setCurrentTab(tab.id);
        navigate(formatPatientPageTabUrl(patient.id, tab))?.catch(console.error);
      }
    },
    [navigate, patient?.id, tabs]
  );

  // Rectify the active tab UI with the current URL. This is necessary because the active tab can be changed
  // in ways other than clicking on a tab in the navigation bar.
  useEffect(() => {
    const newTab = getTabFromLocation(location, tabs);
    if (newTab && newTab.id !== currentTab) {
      setCurrentTab(newTab.id);
    }
  }, [currentTab, location, tabs]);

  const handleCloseLabsModal = useCallback(() => {
    setIsLabsModalOpen(false);
  }, []);

  if (outcome && !isOk(outcome)) {
    return (
      <Document>
        <OperationOutcomeAlert outcome={outcome} />
      </Document>
    );
  }

  const patientId = patient?.id;
  if (!patientId) {
    return (
      <Document>
        <Loader />
      </Document>
    );
  }

  if (isKenya) {
    return (
      <KenyaChartContext.Provider value={kenyaChart}>
        <div key={getReferenceString(patient)} className={classes.kenyaChart}>
          <PatientBanner patient={patient} />
          {isPhone && <ChartMenu compact tabs={tabs} currentTab={currentTab} onSelect={onTabChange} />}
          <div className={classes.kenyaBody}>
            {!isPhone && (
              <ScrollArea className={classes.kenyaMenu}>
                <ChartMenu tabs={tabs} currentTab={currentTab} onSelect={onTabChange} />
              </ScrollArea>
            )}
            <div className={classes.kenyaContent}>
              <Outlet />
            </div>
          </div>
        </div>
        <RecordVitalsDrawer
          opened={vitalsOpen}
          onClose={() => setVitalsOpen(false)}
          openVisit={openVisit}
          canCheckIn={canCreate(medplum.getAccessPolicy(), 'Encounter')}
          onSaved={() => setChartVersion((v) => v + 1)}
        />
        <TriageDrawer
          opened={triageOpen}
          onClose={() => setTriageOpen(false)}
          openVisit={openVisit}
          onChanged={() => setChartVersion((v) => v + 1)}
        />
        <ConsultDrawer
          opened={consultOpen}
          onClose={() => setConsultOpen(false)}
          patient={patient}
          openVisit={openVisit}
          onChanged={() => setChartVersion((v) => v + 1)}
        />
        <Modal opened={isLabsModalOpen} onClose={handleCloseLabsModal} size="xl" centered title="Order Labs">
          <OrderLabsPage onSubmitLabOrder={handleCloseLabsModal} />
        </Modal>
      </KenyaChartContext.Provider>
    );
  }

  return (
    <>
      <div key={getReferenceString(patient)} className={classes.container}>
        <div className={classes.sidebar}>
          <ScrollArea className={classes.scrollArea}>
            <PatientSummary
              patient={patient}
              onClickResource={(resource) =>
                navigate(`/Patient/${patientId}/${resource.resourceType}/${resource.id}`)?.catch(console.error)
              }
              sections={sections}
            />
          </ScrollArea>
        </div>

        <div className={classes.content}>
          <PatientTabsNavigation tabs={tabs} currentTab={currentTab} onTabChange={onTabChange} />
          <Outlet />
        </div>
      </div>
      <Modal opened={isLabsModalOpen} onClose={handleCloseLabsModal} size="xl" centered title="Order Labs">
        <OrderLabsPage onSubmitLabOrder={handleCloseLabsModal} />
      </Modal>
    </>
  );
}
