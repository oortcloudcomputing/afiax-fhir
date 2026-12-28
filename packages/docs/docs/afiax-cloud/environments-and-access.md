---
sidebar_position: 3
---

# Environments and access

This page is for developers who connect software to Afiax, such as a laboratory system, a mobile app, a reporting tool,
or an insurer's system. You build in a free project with synthetic data, and then request production access.

## The two environments

| | UAT (integration testing) | Production |
| --- | --- | --- |
| **FHIR API base URL** | `https://fhir.uat.afiax.africa/fhir/R4/` | `https://fhir.afiax.africa/fhir/R4/` |
| **OAuth2 token endpoint** | `https://fhir.uat.afiax.africa/oauth2/token` | `https://fhir.afiax.africa/oauth2/token` |
| **Admin app** | `https://app.uat.afiax.africa` | `https://app.afiax.africa` |
| **Data** | Synthetic only. Never load real patient data. | Real patient data |
| **National systems** | SHA, HIE and KHIS test systems | SHA, HIE and KHIS production systems |
| **Access** | Self-service: [create a free project](/docs/tutorials/register) | On request, after your integration passes testing in UAT |

## Build in a free project

1. [Create a free project](/docs/tutorials/register). You get a client ID and client secret right away.
2. Follow the [quickstart](/docs/quickstart) to get a token and call the API.
3. Build and test your integration with synthetic data.

If you need something that a free project doesn't include, such as Bots, national test systems, or a narrower
[access policy](/docs/access/access-policies), email [support@afiax.africa](mailto:support@afiax.africa). Include your
project ID and what you're building.

## Move to production

1. Email [support@afiax.africa](mailto:support@afiax.africa) with the following:
   - Your organization and a contact person
   - What your integration does
   - The resources that it reads and writes, such as "read Patient and Observation, write DiagnosticReport"
   - The facilities that agreed to use it
2. Oortcloud reviews the integration, the data that it uses, and its access policy.
3. Oortcloud issues production credentials that are limited to those facilities.

## Rules for partners

- **Least privilege.** Ask only for the resources you need. Access policies are enforced on every request.
- **Every call is audited.** All reads and writes create an audit record, kept for 20 years.
- **No real data outside production.** Never copy production data into UAT or your own test systems.
- **Data stays in Kenya.** If your system stores identifiable patient data it receives from Afiax, it must also keep that data in Kenya.
- **Keep secrets safe.** Store client secrets in a secrets manager, never in code. If one leaks, email [security@afiax.africa](mailto:security@afiax.africa) at once and we will rotate it.

## Rate limits

API requests are rate limited per client. See [Rate limits](/docs/rate-limits). If you need higher limits for a bulk job, ask support before you run it.
