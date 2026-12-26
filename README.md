# Afiax FHIR

**Build health apps for Africa on a hosted FHIR R4 API.**

Afiax FHIR is the clinical core of [Afiax Connected Healthcare](https://afiax.africa). Oortcloud Computing Limited runs
it for you: you call the API, and we operate the servers, databases, backups, security updates, and national
integrations.

**[Create a free project](https://account.oortcloudcomputing.co.ke/signup?for=me&uses=developer)** ·
[Quickstart](https://www.fhirdocs.afiax.africa/docs/quickstart) ·
[Documentation](https://www.fhirdocs.afiax.africa) ·
[API reference](https://www.fhirdocs.afiax.africa/docs/api)

---

## Start building

You don't need to install or host anything.

1. [Create a free Oortcloud account](https://account.oortcloudcomputing.co.ke/signup?for=me&uses=developer) and select
   **Developer sandbox**.
2. On **My account**, click **Create my sandbox**. You get your own FHIR project and an API key.
3. Get an access token, and then call the API:

   ```bash
   export AFIAX_CLIENT_ID="YOUR_CLIENT_ID"
   export AFIAX_CLIENT_SECRET="YOUR_CLIENT_SECRET"

   TOKEN=$(curl -s https://fhir.uat.afiax.africa/oauth2/token \
     -d grant_type=client_credentials \
     -d client_id="$AFIAX_CLIENT_ID" \
     -d client_secret="$AFIAX_CLIENT_SECRET" | jq -r .access_token)

   curl -s "https://fhir.uat.afiax.africa/fhir/R4/Patient?_count=5" \
     -H "Authorization: Bearer $TOKEN"
   ```

The [quickstart](https://www.fhirdocs.afiax.africa/docs/quickstart) covers the same steps in detail, with a TypeScript
example.

> **Caution:** Free projects are for synthetic data only. Never store real patient data in them.

## Plans

| Plan | What you get | Data |
|---|---|---|
| **Developer** | A sandbox project and community support | Synthetic only |
| **Production** | A production project hosted in Kenya, with backups and monitoring | Real patient data |
| **Enterprise** | A dedicated Afiax FHIR server, higher limits, and named support | Real patient data |

The Developer plan is free, and you don't need a card. For the other plans, see
[current prices](https://www.oortcloudcomputing.co.ke/products/afiax-fhir-platform/).

To move from a free project to production, see
[Environments and access](https://www.fhirdocs.afiax.africa/docs/afiax-cloud/environments-and-access).

## What you can build with

| Capability | What it does |
|---|---|
| [FHIR R4 API](https://www.fhirdocs.afiax.africa/docs/fhir-datastore) | Create, read, search, and update clinical records |
| [OAuth 2.0 and SMART App Launch](https://www.fhirdocs.afiax.africa/docs/auth) | Sign in users and authorize server-to-server access |
| [Subscriptions](https://www.fhirdocs.afiax.africa/docs/subscriptions) | Call your webhook when a record changes |
| [Bots](https://www.fhirdocs.afiax.africa/docs/bots) | Run your code next to your data. Turned on by request |
| [React components](https://www.fhirdocs.afiax.africa/docs/react) | Build clinical screens faster |
| [Kenya country pack](https://www.fhirdocs.afiax.africa/docs/country-packs/kenya) | Work with Kenya's registries, SHA claims, terminology, and disease reporting |

---

## Kenya — first production country pack

Kenya is the first live reference implementation. The Kenya pack connects Afiax FHIR to the national health infrastructure:

| Capability | System | Status |
|---|---|---|
| Facility registry lookup and verification | [DHA AfyaLink HIE](https://dha.go.ke/afyalink) | Live |
| Practitioner registry lookup and verification | DHA AfyaLink HIE | Live |
| Coverage eligibility check | Social Health Authority (SHA) | Live |
| National claims submission | SHA Claims API | Live |
| Claims status tracking | SHA Claims API | Live |
| Private insurer pre-authorization | Coverage `$capture-preauthorization` | Live |
| Private insurer payment recording | Claim `$record-insurance-payment` | Live |
| Patient payment (cash/card/M-Pesa/Afiax Pay) | Claim `$post-patient-payment` | Live |
| ERPNext billing sync | Claim `$push-to-erpnext` | Live |
| IDSR immediate disease notification | Kenya Health Act 2017 s.57 | Live |
| MOH 505 weekly aggregate export | KHIS / DHIS2 | Live |
| Full audit trail | IHE ATNA / HMPR 2025 | Live |

The Kenya pack is being built toward DHA certification (application AFP-2016-KTA4, system category HMIS + Afiax Clinical Suite).

---

## Architecture

| Layer | What it is |
|---|---|
| **Country-neutral core** | FHIR R4 resources, access control, audit trail, Bots, subscriptions, and workflow operations |
| **Country packs** | Overlays that add national terminology, registries, payers, and compliance requirements |
| **Tenant overlays** | Each customer's secrets, settings, and workflow options, without changes to shared code |

Kenya's rules stay in the Kenya pack and out of the core, so supporting another country means writing a new pack, not
forking the platform. For details, see the
[architecture overview](https://www.fhirdocs.afiax.africa/docs/architecture).

## FHIR compliance

The server implements [FHIR R4](https://hl7.org/fhir/R4/) and targets these guides:

- [SMART App Launch](https://hl7.org/fhir/smart-app-launch/): OAuth 2.0 and PKCE authorization
- [Da Vinci Prior Authorization](https://hl7.org/fhir/us/davinci-pas/): pre-authorization workflow
- [IHE ATNA](https://profiles.ihe.net/ITI/TF/Volume1/ch-9.html): audit trail and node authentication
- HMPR 2025 (Kenya): audit event structure and retention

---

## Contribute to this repository

This repository is for people who want to read, audit, or improve the Afiax FHIR source code. If you want to build an
app, [create a free project](https://account.oortcloudcomputing.co.ke/signup?for=me&uses=developer) instead.

1. Read the [contributing guide](https://www.fhirdocs.afiax.africa/docs/contributing).
2. [Run the stack locally](https://www.fhirdocs.afiax.africa/docs/contributing/run-the-stack) to test your change.
3. Branch from `kenya`, and open your pull request against `kenya`. Use
   [Conventional Commits](https://www.conventionalcommits.org/), such as `feat(kenya): ...`.

For the Kenya code map, operations, and tests, see
[Kenya pack internals](https://www.fhirdocs.afiax.africa/docs/contributing/kenya-pack-internals).

To report a bug, [open an issue](https://github.com/oortcloudcomputing/afiax-fhir/issues). To report a security problem,
email [security@afiax.africa](mailto:security@afiax.africa), and don't open a public issue.

### Can I host Afiax FHIR myself?

The license allows it, but we don't offer it to new users. There are no installation guides, support, or service levels
for new self-hosted servers, and national integrations need credentials that you'd have to get yourself. We recommend
the hosted plans. If you already run Afiax FHIR with our help, that help continues.

If your
facility needs Afiax on its own hardware, ask about
[managed on-premises](mailto:info@afiax.africa), which Oortcloud installs and runs.

---

## License

Afiax FHIR is licensed under the **GNU Affero General Public License v3** (`AGPL-3.0-only`), see `LICENSE`.
If you run a modified version as a network service, the AGPL requires you to offer its source to its users.

It is built on [Medplum](https://github.com/medplum/medplum), which Orangebot, Inc. and the Medplum
contributors publish under the **Apache License 2.0** (`LICENSE.txt`, `NOTICE`). Files from Medplum keep their
original copyright and `Apache-2.0` notice; files written by Oortcloud Computing Limited carry
`SPDX-License-Identifier: AGPL-3.0-only`. Packages that mix both say `Apache-2.0 AND AGPL-3.0-only`.
"Medplum" is a registered trademark of Orangebot, Inc.; Afiax FHIR is not affiliated with or endorsed by Medplum.

Built by [Oortcloud Computing Limited](https://afiax.africa) · Nairobi, Kenya
