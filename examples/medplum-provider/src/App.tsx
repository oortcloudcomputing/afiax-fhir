// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { getProjectSettingString, getReferenceString } from '@medplum/core';
import { useDoseSpotNotifications } from '@medplum/dosespot-react';
import {
  AppShell,
  IdleSignOut,
  Loading,
  Logo,
  OortcloudAccountRedirect,
  oortcloudAccountUrl,
  useMedplum,
  useMedplumProfile,
} from '@medplum/react';
import {
  IconAmbulance,
  IconApps,
  IconBed,
  IconBook2,
  IconBuildingStore,
  IconCalendarEvent,
  IconClipboardCheck,
  IconClock,
  IconHeartbeat,
  IconListCheck,
  IconMail,
  IconPill,
  IconSettingsAutomation,
  IconUserCircle,
  IconUserPlus,
  IconUsers,
  IconVideo,
} from '@tabler/icons-react';
import type { JSX } from 'react';
import { Suspense, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router';
import {
  CashierPath,
  getKenyaRoleHome,
  getKenyaRoleMenus,
  getKenyaStaffRole,
  InboxPath,
  LabPath,
  NurseTasksPath,
  PatientListPath,
  TrackingBoardPath,
  VisitBoardPath,
} from './components/kenya/kenyaRoleMenu';
import { TaskDetailsModal } from './components/tasks/TaskDetailsModal';
import { hasDoseSpotIdentifier } from './components/utils';
import { getConfig, getIdleTimeoutMs } from './config';
import './index.css';

/** The Afiax Prescription Network project's tenant id (afiax-services src/erx/directory.ts). */
const NetworkTenantId = 'afiax-prescription-network';

const SETUP_DISMISSED_KEY = 'medplum-provider-setup-completed';

import { BedReferralAlerts } from './components/kenya/BedReferralAlerts';
import { EmergencyAlerts } from './components/kenya/EmergencyAlerts';
import { KenyaBottomNav } from './components/kenya/KenyaBottomNav';
import { PharmacyOrderAlerts } from './components/kenya/PharmacyOrderAlerts';
import { EncounterChartPage } from './pages/encounter/EncounterChartPage';
import { EncounterModal } from './pages/encounter/EncounterModal';
import { GetStartedPage } from './pages/getstarted/GetStartedPage';
import { DoseSpotFavoritesPage } from './pages/integrations/DoseSpotFavoritesPage';
import { DoseSpotNotificationsPage } from './pages/integrations/DoseSpotNotificationsPage';
import { IntegrationsPage } from './pages/integrations/IntegrationsPage';
import { BedBoardPage } from './pages/kenya/BedBoardPage';
import { BedReferralsPage } from './pages/kenya/BedReferralsPage';
import { CashierPage } from './pages/kenya/CashierPage';
import { ClinicHoursPage } from './pages/kenya/ClinicHoursPage';
import { DepartmentQueuePage } from './pages/kenya/DepartmentQueuePage';
import { HomeReadingsPage } from './pages/kenya/HomeReadingsPage';
import { InboxPage } from './pages/kenya/InboxPage';
import { LabPage } from './pages/kenya/LabPage';
import { MarketplaceFacilityPage } from './pages/kenya/MarketplaceFacilityPage';
import { MarketplaceProfilePage } from './pages/kenya/MarketplaceProfilePage';
import { NurseTasksPage } from './pages/kenya/NurseTasksPage';
import { OfferRequestsPage } from './pages/kenya/OfferRequestsPage';
import { PatientListPage } from './pages/kenya/PatientListPage';
import { PharmacyPage } from './pages/kenya/PharmacyPage';
import { TrackingBoardPage } from './pages/kenya/TrackingBoardPage';
import { VideoVisitsPage } from './pages/kenya/VideoVisitsPage';
import { VisitBoardPage } from './pages/kenya/VisitBoardPage';
import { MessagesPage } from './pages/messages/MessagesPage';
import { CommunicationTab } from './pages/patient/CommunicationTab';
import { DoseSpotTab } from './pages/patient/DoseSpotTab';
import { EditTab } from './pages/patient/EditTab';
import { ExportTab } from './pages/patient/ExportTab';
import { IntakeFormPage } from './pages/patient/IntakeFormPage';
import {
  KenyaClinicalSummaryTab,
  KenyaImmunizationsTab,
  KenyaNationalRecordsTab,
} from './pages/patient/KenyaPatientTabs';
import { KenyaRegistrationPage } from './pages/patient/KenyaRegistrationPage';
import { KenyaSummaryPage } from './pages/patient/KenyaSummaryPage';
import { KenyaVitalsPage } from './pages/patient/KenyaVitalsPage';
import { LabsPage } from './pages/patient/LabsPage';
import { MedicationsPage } from './pages/patient/MedicationsPage';
import { PatientPage } from './pages/patient/PatientPage';
import { PatientSearchPage } from './pages/patient/PatientSearchPage';
import { TasksTab } from './pages/patient/TasksTab';
import { TimelineTab } from './pages/patient/TimelineTab';
import { ResourceCreatePage } from './pages/resource/ResourceCreatePage';
import { ResourceDetailPage } from './pages/resource/ResourceDetailPage';
import { ResourceEditPage } from './pages/resource/ResourceEditPage';
import { ResourceHistoryPage } from './pages/resource/ResourceHistoryPage';
import { ResourcePage } from './pages/resource/ResourcePage';
import { SchedulePage } from './pages/schedule/SchedulePage';
import { SearchPage } from './pages/SearchPage';
import { SignInPage } from './pages/SignInPage';
import { SpacesPage } from './pages/spaces/SpacesPage';
import { TasksPage } from './pages/tasks/TasksPage';
import { canReadClinicalRecord } from './utils/clinicalAccess';

export function App(): JSX.Element | null {
  const medplum = useMedplum();
  const profile = useMedplumProfile();
  const doseSpotCount = useDoseSpotNotifications();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const [setupDismissed, setSetupDismissed] = useState(() => localStorage.getItem(SETUP_DISMISSED_KEY) === 'true');

  const handleDismissSetup = (): void => {
    localStorage.setItem(SETUP_DISMISSED_KEY, 'true');
    setSetupDismissed(true);
  };

  if (medplum.isLoading()) {
    return null;
  }

  const membership = medplum.getProjectMembership();
  const isKenya = getProjectSettingString(medplum.getProject(), 'countryPack') === 'kenya';
  // A chemist in the Afiax Prescription Network (ADR-016 §3b) only answers offer requests there
  const isNetworkChemist = getProjectSettingString(medplum.getProject(), 'oortcloudTenant') === NetworkTenantId;
  // DoseSpot is US e-prescribing; Kenya prescribes through Kenya orders (KNHTS, CDS, pharmacy queue)
  const hasDoseSpot = !isKenya && hasDoseSpotIdentifier(membership);
  // Pharmacy staff hear about new prescriptions on every page
  const isPharmacyStaff = isKenya && getKenyaStaffRole(medplum.getUserConfiguration()) === 'pharmacy';
  const kenyaRole = getKenyaStaffRole(medplum.getUserConfiguration());
  // Staff who act on an emergency: nurses, clinicians and facility admins (and project admins)
  const seesEmergencies =
    canReadClinicalRecord(medplum) && (!kenyaRole || ['nurse', 'clinician', 'facility-admin'].includes(kenyaRole));
  // Kenya staff with a role (front desk, nurse, clinician, ...) get that role's menu
  let kenyaRoleMenus = isKenya ? getKenyaRoleMenus(medplum.getUserConfiguration(), getConfig().adminAppUrl) : undefined;
  if (isNetworkChemist) {
    kenyaRoleMenus = [{ links: [{ icon: <IconPill />, label: 'Offer requests', href: '/erx/offers' }] }];
  }
  let home = setupDismissed ? '/Patient?_count=20&_fields=name,email,gender&_sort=-_lastUpdated' : '/getstarted';
  // Kenya staff land on their role's worklist (visit board, pharmacy, lab queue, bills), never on set-up
  const kenyaRoleHome = isKenya ? getKenyaRoleHome(medplum.getUserConfiguration()) : undefined;
  if (kenyaRoleHome) {
    home = kenyaRoleHome;
  } else if (isKenya && setupDismissed) {
    home = VisitBoardPath;
  }
  if (isNetworkChemist) {
    home = '/erx/offers';
  }

  return (
    <AppShell
      logo={<Logo size={24} />}
      pathname={location.pathname}
      searchParams={searchParams}
      layoutVersion="v2"
      showLayoutVersionToggle={false}
      menus={
        profile
          ? [
              ...(kenyaRoleMenus ?? [
                {
                  links: [
                    { icon: <IconBook2 />, label: 'Spaces', href: '/Spaces/Communication' },
                    {
                      icon: <IconUsers />,
                      label: 'Patients',
                      href: '/Patient?_count=20&_fields=name,email,gender&_sort=-_lastUpdated',
                    },
                    { icon: <IconCalendarEvent />, label: 'Schedule', href: '/schedule' },
                    {
                      icon: <IconMail />,
                      label: 'Messages',
                      href: `/Communication?status=in-progress`,
                      notificationCount: {
                        resourceType: 'Communication',
                        countCriteria:
                          'status=in-progress&_has:Communication:part-of:_id:not=null&identifier:not=ai-message-topic&_summary=count',
                        subscriptionCriteria: `Communication?status=in-progress&_has:Communication:part-of:_id:not=null&identifier:not=ai-message-topic`,
                      },
                    },
                    {
                      icon: <IconClipboardCheck />,
                      label: 'Tasks',
                      href: `/Task?owner=${getReferenceString(profile)}&_sort=-_lastUpdated&status=requested,ready,received,accepted,in-progress,draft`,
                      notificationCount: {
                        resourceType: 'Task',
                        countCriteria: `owner=${getReferenceString(profile)}&status=requested,ready,received,accepted,in-progress,draft&_summary=count`,
                        subscriptionCriteria: `Task?owner=${getReferenceString(profile)}&status=requested,ready,received,accepted,in-progress,draft`,
                      },
                    },
                  ],
                },
                {
                  title: 'Quick Links',
                  links: [
                    ...(!setupDismissed
                      ? [
                          {
                            icon: <IconSettingsAutomation />,
                            label: 'Get Started',
                            href: '/getstarted',
                            onDismiss: handleDismissSetup,
                          },
                        ]
                      : []),
                    { icon: <IconUserPlus />, label: 'New Patient', href: '/onboarding' },
                    ...(isKenya ? [{ icon: <IconListCheck />, label: "Today's visits", href: VisitBoardPath }] : []),
                    // Kenya staff without a role still reach the department queues
                    ...(isKenya ? [{ icon: <IconListCheck />, label: 'Department queues', href: '/kenya/queue' }] : []),
                    ...(isKenya ? [{ icon: <IconBed />, label: 'Bed board', href: '/kenya/beds' }] : []),
                    ...(isKenya
                      ? [{ icon: <IconAmbulance />, label: 'Bed referrals', href: '/kenya/bed-referrals' }]
                      : []),
                    ...(isKenya ? [{ icon: <IconClock />, label: 'Clinic hours', href: '/kenya/clinic-hours' }] : []),
                    // Marketplace (ADR-018 §B): every practitioner edits only their own profile; the facility
                    // admin manages the facility and checks registrations
                    ...(isKenya
                      ? [
                          {
                            icon: <IconUserCircle />,
                            label: 'My marketplace profile',
                            href: '/kenya/marketplace/profile',
                          },
                        ]
                      : []),
                    ...(isKenya ? [{ icon: <IconVideo />, label: 'Video visits', href: '/kenya/video-visits' }] : []),
                    // Vital signs patients take at home in My Afiax, and their alerts (ADR-012 §4)
                    ...(isKenya
                      ? [{ icon: <IconHeartbeat />, label: 'Home readings', href: '/kenya/home-readings' }]
                      : []),
                    ...(isKenya && membership?.admin
                      ? [
                          {
                            icon: <IconBuildingStore />,
                            label: 'Facility marketplace',
                            href: '/kenya/marketplace/facility',
                          },
                        ]
                      : []),
                    { icon: <IconApps />, label: 'Enterprise apps', href: '/integrations' },
                    ...(hasDoseSpot
                      ? [
                          {
                            icon: <IconPill />,
                            label: 'DoseSpot',
                            href: '/dosespot',
                            alert: true,
                            count: doseSpotCount ?? 0,
                          },
                        ]
                      : []),
                  ],
                },
              ]),
              // The way back: the Oortcloud account lists every service the organisation has
              ...(oortcloudAccountUrl()
                ? [
                    {
                      title: 'Oortcloud',
                      links: [{ icon: <IconApps />, label: 'Account and other apps', href: '/oortcloud' }],
                    },
                  ]
                : []),
            ]
          : undefined
      }
      resourceTypeSearchDisabled={true}
      spotlightPatientsOnly={true}
    >
      {/* Bed referral news on every page (ADR-018 §C): pop-up, sound, browser notification */}
      {isKenya && profile ? <BedReferralAlerts /> : null}
      {/* Emergencies: loud alert and a red bar for clinical staff until a clinician sees them */}
      {isKenya && profile && seesEmergencies ? <EmergencyAlerts /> : null}
      {isKenya && profile && (isPharmacyStaff || location.pathname.startsWith('/kenya/pharmacy')) ? (
        <PharmacyOrderAlerts />
      ) : null}
      <Suspense fallback={<Loading />}>
        <Routes>
          {profile ? (
            <>
              <Route path="/getstarted" element={<GetStartedPage />} />
              <Route path="/Spaces/Communication" element={<SpacesPage />}>
                <Route index element={<SpacesPage />} />
                <Route path=":topicId" element={<SpacesPage />} />
              </Route>
              <Route path="/" element={<Navigate to={home} replace />} />
              {/* Kenya registers patients through the DHA Client Registry */}
              <Route path="/Patient/new" element={isKenya ? <KenyaRegistrationPage /> : <ResourceCreatePage />} />
              <Route path="/Patient/:patientId" element={<PatientPage />}>
                <Route path="Encounter/new" element={<EncounterModal />} />
                <Route path="Encounter/:encounterId" element={<EncounterChartPage />}>
                  <Route path="Task/:taskId" element={<TaskDetailsModal />} />
                </Route>
                <Route path="edit" element={<EditTab />} />
                <Route path="Communication" element={<CommunicationTab />} />
                <Route path="Communication/:messageId" element={<CommunicationTab />} />
                <Route path="Task" element={<TasksTab />} />
                <Route path="Task/:taskId" element={<TasksTab />} />
                {hasDoseSpot && <Route path="dosespot" element={<DoseSpotTab />} />}
                <Route path="timeline" element={<TimelineTab />} />
                {isKenya && <Route path="summary" element={<KenyaSummaryPage />} />}
                {isKenya && <Route path="vitals" element={<KenyaVitalsPage />} />}
                {isKenya && <Route path="kenya-summary" element={<KenyaClinicalSummaryTab />} />}
                {isKenya && <Route path="kenya-immunizations" element={<KenyaImmunizationsTab />} />}
                {isKenya && <Route path="kenya-national" element={<KenyaNationalRecordsTab />} />}
                <Route path="export" element={<ExportTab />} />
                <Route path="ServiceRequest" element={<LabsPage />} />
                <Route path="ServiceRequest/:serviceRequestId" element={<LabsPage />} />
                <Route path="MedicationRequest" element={<MedicationsPage />} />
                <Route path=":resourceType" element={<PatientSearchPage />} />
                <Route path=":resourceType/new" element={<ResourceCreatePage />} />
                <Route path=":resourceType/:id" element={<ResourcePage />}>
                  <Route path="" element={<ResourceDetailPage />} />
                  <Route path="edit" element={<ResourceEditPage />} />
                  <Route path="history" element={<ResourceHistoryPage />} />
                </Route>
                <Route path="" element={isKenya ? <KenyaSummaryPage /> : <TimelineTab />} />
              </Route>
              <Route path="/Communication" element={<MessagesPage />}>
                <Route index element={<MessagesPage />} />
                <Route path=":messageId" element={<MessagesPage />} />
              </Route>
              <Route path="Task" element={<TasksPage />} />
              <Route path="Task/:taskId" element={<TasksPage />} />
              <Route path="/onboarding" element={isKenya ? <KenyaRegistrationPage /> : <IntakeFormPage />} />
              <Route path="/schedule" element={<SchedulePage />} />
              {isKenya && <Route path="/kenya/queue/:department" element={<DepartmentQueuePage />} />}
              {isKenya && <Route path="/kenya/queue" element={<Navigate to="/kenya/pharmacy" replace />} />}
              {isKenya && <Route path="/kenya/queue/pharmacy" element={<Navigate to="/kenya/pharmacy" replace />} />}
              {isKenya && <Route path="/kenya/pharmacy" element={<PharmacyPage />} />}
              {isKenya && <Route path="/kenya/pharmacy/dispense" element={<PharmacyPage />} />}
              {isKenya && <Route path="/kenya/pharmacy/stock" element={<PharmacyPage />} />}
              {isKenya && <Route path="/kenya/pharmacy/counter" element={<PharmacyPage />} />}
              {isKenya && <Route path={VisitBoardPath} element={<VisitBoardPage />} />}
              {isKenya && <Route path={InboxPath} element={<InboxPage />} />}
              {isKenya && <Route path={CashierPath} element={<CashierPage />} />}
              {isKenya && <Route path={`${CashierPath}/till`} element={<CashierPage />} />}
              {isKenya && <Route path={LabPath} element={<LabPage />} />}
              {isKenya && <Route path={NurseTasksPath} element={<NurseTasksPage />} />}
              {isKenya && <Route path={PatientListPath} element={<PatientListPage />} />}
              {isKenya && <Route path={TrackingBoardPath} element={<TrackingBoardPage />} />}
              {isKenya && <Route path="/kenya/beds" element={<BedBoardPage />} />}
              {isKenya && <Route path="/kenya/bed-referrals" element={<BedReferralsPage />} />}
              {isKenya && <Route path="/kenya/clinic-hours" element={<ClinicHoursPage />} />}
              {isKenya && <Route path="/kenya/marketplace/profile" element={<MarketplaceProfilePage />} />}
              {isKenya && <Route path="/kenya/marketplace/facility" element={<MarketplaceFacilityPage />} />}
              {isKenya && <Route path="/kenya/video-visits" element={<VideoVisitsPage />} />}
              {isKenya && <Route path="/kenya/home-readings" element={<HomeReadingsPage />} />}
              {isNetworkChemist && <Route path="/erx/offers" element={<OfferRequestsPage />} />}
              <Route path="/oortcloud" element={<OortcloudAccountRedirect />} />
              <Route path="/signin" element={<SignInPage />} />
              {hasDoseSpot && <Route path="/dosespot" element={<DoseSpotNotificationsPage />} />}
              <Route path="/integrations" element={<IntegrationsPage />} />
              <Route path="/:resourceType" element={<SearchPage />} />
              <Route path="/:resourceType/new" element={<ResourceCreatePage />} />
              <Route path="/:resourceType/:id" element={<ResourcePage />}>
                <Route path="" element={<ResourceDetailPage />} />
                <Route path="edit" element={<ResourceEditPage />} />
                <Route path="history" element={<ResourceHistoryPage />} />
              </Route>
              {hasDoseSpot && <Route path="/integrations/dosespot" element={<DoseSpotFavoritesPage />} />}
            </>
          ) : (
            <>
              <Route path="/signin" element={<SignInPage />} />
              <Route path="*" element={<Navigate to="/signin" replace />} />
            </>
          )}
        </Routes>
      </Suspense>
      {/* Phones: the role's main destinations in a bottom bar (Material 3 navigation bar) */}
      {isKenya && profile && kenyaRoleMenus && !isNetworkChemist ? <KenyaBottomNav menus={kenyaRoleMenus} /> : null}
      <IdleSignOut timeoutMs={getIdleTimeoutMs()} />
    </AppShell>
  );
}
