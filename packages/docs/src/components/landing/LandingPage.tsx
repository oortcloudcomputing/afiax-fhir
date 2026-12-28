// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import Link from '@docusaurus/Link';
import {
  IconBuildingHospital,
  IconCash,
  IconDeviceMobile,
  IconFileInvoice,
  IconHeartbeat,
  IconLanguage,
  IconLock,
  IconPlugConnected,
  IconStethoscope,
  IconUserHeart,
  IconWifiOff,
  IconWoman,
} from '@tabler/icons-react';
import Layout from '@theme/Layout';
import type { JSX } from 'react';
import { useEffect } from 'react';
import { Certification, foundation } from '../Certification';
import { Feature, FeatureGrid } from './FeatureGrid';
import styles from './LandingPage.module.css';
import { Section } from './Section';
import { SectionHeader } from './SectionHeader';

const signUp = 'https://account.oortcloudcomputing.co.ke/signup?for=me&uses=developer';

export function LandingPage(): JSX.Element {
  useEffect(() => {
    const navbar = document.querySelector<HTMLElement>('.navbar');
    if (!navbar) {
      return undefined;
    }

    function onScroll(): void {
      navbar?.classList.toggle('onScroll', window.scrollY !== 0);
    }
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <div className="page">
      <Layout description="Build medical apps on a certified foundation: patient records, SHA claims, M-Pesa, sign-in and audit are already done.">
        <div className={styles.landingContent}>
          <div className={styles.heroSplit}>
            <div>
              <h1 className={styles.heroTitle}>Build your medical app. The hard part is done.</h1>
              <p className={styles.heroText}>
                Afiax gives you a {foundation} with everything in the box: patient records, sign-in, SHA claims, M-Pesa
                and a working patient app. Start from there, and spend your time on your idea.
              </p>
              <div className={styles.heroButtons}>
                <Link to="/docs/my-afiax" className={styles.purpleButton}>
                  Build on My Afiax
                </Link>
                <Link to={signUp} className={styles.ctaWhiteButton}>
                  Create a free project
                </Link>
              </div>
            </div>
            <Link to="/docs/my-afiax">
              <img
                src="/img/my-afiax/sugar.webp"
                alt="My Afiax, the patient app that you can build on, showing a blood sugar chart"
                width="1200"
                height="760"
              />
            </Link>
          </div>
          <SectionHeader>
            <h2>What you no longer have to build</h2>
            <p>
              Health apps stall on the same things every time. We&apos;ve built them, we run them, and we keep them up
              to date.
            </p>
          </SectionHeader>
          <Section>
            <FeatureGrid columns={3}>
              <Feature title="Patient records" icon={<IconHeartbeat />}>
                Visits, diagnoses, results, medicines and vaccines, on the FHIR standard and coded in ICD-11.
              </Feature>
              <Feature title="Sign-in and permissions" icon={<IconLock />}>
                Accounts for patients and staff, access rules on every request, and a full audit trail.
              </Feature>
              <Feature title="SHA claims" icon={<IconFileInvoice />}>
                Eligibility, pre-authorisation and claims, built from what the clinician already recorded.
              </Feature>
              <Feature title="M-Pesa" icon={<IconCash />}>
                Prompt a patient&apos;s phone, confirm the payment, and record it against the visit.
              </Feature>
              <Feature title="A patient app" icon={<IconDeviceMobile />}>
                My Afiax is yours to copy and change. Add your page, your language and your logo.
              </Feature>
              <Feature title="Hosting in Kenya" icon={<IconBuildingHospital />}>
                Servers, backups, updates and security, with patient data kept in the country.
              </Feature>
            </FeatureGrid>
          </Section>
          <SectionHeader>
            <h2>Start from an idea like yours</h2>
          </SectionHeader>
          <Section>
            <FeatureGrid columns={3}>
              <Feature
                title="Diabetes and blood pressure"
                icon={<IconUserHeart />}
                linkText="Add a health measure"
                linkRef="/docs/my-afiax/add-a-measure"
              >
                Patients record readings at home, and their clinician sees the trend before the next clinic day.
              </Feature>
              <Feature
                title="Mothers and babies"
                icon={<IconWoman />}
                linkText="Add a page"
                linkRef="/docs/my-afiax/add-a-page"
              >
                Antenatal visits and vaccine dates, on the phone that the family already has.
              </Feature>
              <Feature
                title="Your own clinic’s app"
                icon={<IconStethoscope />}
                linkText="Take M-Pesa payments"
                linkRef="/docs/my-afiax/take-payments"
              >
                Your name and colours, with booking, results and payment in one place.
              </Feature>
              <Feature
                title="A facility on KenyaEMR"
                icon={<IconPlugConnected />}
                linkText="Connect an EHR"
                linkRef="/docs/connect"
              >
                The facility keeps the system that it knows. You add the patient app.
              </Feature>
              <Feature
                title="Care in Kiswahili"
                icon={<IconLanguage />}
                linkText="Make it yours"
                linkRef="/docs/my-afiax/make-it-yours"
              >
                Speak to patients in the language that they use at home.
              </Feature>
              <Feature
                title="Work without internet"
                icon={<IconWifiOff />}
                linkText="Run it on your computer"
                linkRef="/docs/my-afiax/run-it"
              >
                Build and test on your laptop with a made-up patient, even when the power goes.
              </Feature>
            </FeatureGrid>
          </Section>
        </div>
        <div className={styles.ctaBanner}>
          <div className={`${styles.landingContent} ${styles.ctaBannerInner}`}>
            <h2>Free to build. You pay when a facility goes live.</h2>
            <p className={styles.ctaBannerDescription}>
              <Certification /> Your app starts from there.
            </p>
            <div className={styles.heroButtons}>
              <Link to={signUp} className={styles.purpleButton}>
                Create a free project
              </Link>
              <Link to="/docs/quickstart" className={styles.ctaWhiteButton}>
                Read the quickstart
              </Link>
            </div>
          </div>
        </div>
      </Layout>
    </div>
  );
}
