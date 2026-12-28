---
sidebar_position: 1
---

# How Afiax is built

You don't need this section to build an app. Read it when you want to know why something works the way it does, or when you're adding to Afiax itself.

## Four layers

| Layer | What it holds | Who changes it |
| --- | --- | --- |
| **Your app** | Your pages, your rules and your name | You |
| **Afiax apps** | My Afiax and Afiax Provider | You can copy them |
| **Kenya pack** | SHA, ICD-11 and KNHTS, KHIS, and the national registries | Oortcloud keeps it up to date |
| **Afiax FHIR** | Patient records, access rules, audit, Bots and the API | Oortcloud runs it |

Each layer only talks to the one below it. When SHA changes its rules, we change the Kenya pack, and your app stays the same.

## Rules that protect your app

- **One record.** The patient's record in Afiax FHIR is the truth. Claims, reports and messages are made from it.
- **No shortcuts to national systems.** Apps never call SHA or the national exchange directly. Afiax does, so that keys stay safe and every call is logged.
- **Everything leaves a trace.** Each important step is saved as a `Task` or an `AuditEvent`, so you can always see what happened.
- **Money is separate.** Accounts and payments live in their own systems. A mistake there can't change a patient's record.

## Read more

- [Platform foundation](./platform-foundation.md): what comes from Medplum, and what Afiax added
- [The record model](./canonical-model.md): which FHIR resources Afiax uses, and how
- [What connects to what](./integration-boundaries.md)
- Money: [Afiax Billing](./afiax-billing-boundary.md), [Afiax Pay](./afiax-pay-boundary.md) and [how they fit together](./financial-architecture.md)
- [Whole platform](./enterprise-platform.md)
- [Kenya and other countries](/docs/country-packs)
