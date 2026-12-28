---
sidebar_position: 3
description: Where each part of My Afiax lives, and how a page gets a patient's data.
---

# Find your way around the code

My Afiax is a React app. Each page asks Afiax FHIR for the patient's records, and Afiax decides what that patient is allowed to see.

## Where things are

Everything is in `examples/foomedical`:

| To change | Look in |
| --- | --- |
| The pages and their addresses | `src/Router.tsx` |
| The menu at the top | `src/components/Header.tsx` |
| The home page | `src/pages/HomePage.tsx` |
| Lab results, medicines, vaccines and vital signs | `src/pages/health-record/` |
| The list of vital signs | `src/pages/health-record/Measurement.data.ts` |
| Booking a visit | `src/pages/GetCarePage.tsx` |
| The logo | `src/components/Logo.tsx` |
| Colours and text sizes | `src/main.tsx` |
| Settings | `src/config.ts` |
| The made-up patient for offline work | `src/offline/client.ts` |

## How a page gets its data

This is all that the vaccines page needs to do to read a patient's vaccines:

```tsx
const medplum = useMedplum();
const patient = medplum.getProfile() as Patient;
const vaccines = medplum.searchResources('Immunization', 'patient=' + getReferenceString(patient)).read();
```

1. `useMedplum()` returns the client that talks to Afiax. It adds the patient's sign-in to every request.
2. `getProfile()` returns the patient who is signed in.
3. `searchResources()` asks for records of one kind. `.read()` waits for the answer and shows a loading sign until it arrives.

You never write code to check permissions. The server applies the facility's [access policy](/docs/access/access-policies) to every request, so a mistake in your page can't open another patient's record.

## Which records hold what

FHIR is the shared language for health records. Each kind of record is called a *resource*:

| In the app | FHIR resource |
| --- | --- |
| Lab results | [`DiagnosticReport`](/docs/api/fhir/resources/diagnosticreport) |
| Medicines | [`MedicationRequest`](/docs/api/fhir/resources/medicationrequest) |
| Vaccines | [`Immunization`](/docs/api/fhir/resources/immunization) |
| Vital signs | [`Observation`](/docs/api/fhir/resources/observation) |
| Visits | [`Appointment`](/docs/api/fhir/resources/appointment) |
| Messages | [`Communication`](/docs/api/fhir/resources/communication) |
| Care plan tasks | [`Task`](/docs/api/fhir/resources/task) |
| Insurance and SHA cover | [`Coverage`](/docs/api/fhir/resources/coverage) |
| Payments | [`PaymentNotice`](/docs/api/fhir/resources/paymentnotice) |

## Ready-made parts

- `@medplum/react` has forms, tables, a booking calendar and sign-in screens. See [React components](/docs/react).
- `@medplum/kenya-react` has the Afiax look, and Kenyan parts such as patient registration, SHA cover and pharmacy screens.

The `@medplum` name comes from [Medplum](/docs/architecture/platform-foundation), the open source project that Afiax FHIR is built on. `@medplum/kenya-react` is part of this repository and isn't on npm, so build your app inside the repository.

## What's next

[Make it yours](./make-it-yours.mdx).
