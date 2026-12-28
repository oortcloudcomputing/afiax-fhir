---
sidebar_position: 2
description: Create a free Afiax FHIR project, get an access token, and make your first API calls.
---

# Quickstart: call the Afiax FHIR API

In this quickstart, you create a free Afiax FHIR project, get an access token, and then create and search for a
patient. Oortcloud hosts the project, so there's nothing to install on a server.

:::caution Synthetic data only

Free projects run in the UAT environment. Never store real patient data in them. A rebuild of UAT can remove projects, so
keep a script that recreates your test data.

:::

## Before you begin

You need the following:

- An email address
- A terminal with `curl` and [`jq`](https://jqlang.org/)
- For the TypeScript example, [Node.js](https://nodejs.org/) 22.18 or later

## Create a free project

1. Go to [Create an Oortcloud account](https://account.oortcloudcomputing.co.ke/signup?for=me&uses=developer), and enter the code that
   we email to you.
2. Make sure that **Developer sandbox** is selected, and finish signing up.
3. On **My account**, find **Developer sandbox**, and then click **Create my sandbox**.
4. When the project is ready, copy the **Client ID**. To copy the **Client secret**, click **Reveal**.

## Get an access token

1. Store your credentials in environment variables:

   ```bash
   export AFIAX_CLIENT_ID="YOUR_CLIENT_ID"
   export AFIAX_CLIENT_SECRET="YOUR_CLIENT_SECRET"
   ```

   Replace the following:

   - `YOUR_CLIENT_ID`: the client ID from **My account**
   - `YOUR_CLIENT_SECRET`: the client secret from **My account**

2. Request a token:

   ```bash
   TOKEN=$(curl -s https://fhir.uat.afiax.africa/oauth2/token \
     -d grant_type=client_credentials \
     -d client_id="$AFIAX_CLIENT_ID" \
     -d client_secret="$AFIAX_CLIENT_SECRET" | jq -r .access_token)
   ```

3. Check that you got a token:

   ```bash
   test -n "$TOKEN" && test "$TOKEN" != "null" && echo "Token received"
   ```

A token is valid for one hour. When it expires, request another one.

## Create a patient

```bash
curl -s -X POST https://fhir.uat.afiax.africa/fhir/R4/Patient \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/fhir+json" \
  -d '{
    "resourceType": "Patient",
    "name": [{ "given": ["Amina"], "family": "Test" }],
    "gender": "female",
    "birthDate": "1990-04-12"
  }' | jq '{resourceType, id, name}'
```

The response contains the new patient, including the `id` that the server assigned.

## Search for the patient

```bash
curl -s "https://fhir.uat.afiax.africa/fhir/R4/Patient?family=Test" \
  -H "Authorization: Bearer $TOKEN" | jq '.entry[].resource | {id, name}'
```

## Call the API from TypeScript

Afiax FHIR works with the open source `@medplum/core` client library.

1. Create a folder and install the library:

   ```bash
   mkdir afiax-quickstart && cd afiax-quickstart
   npm init -y
   npm install @medplum/core@5.3.1
   ```

2. Create a file named `index.mts` with the following code:

   ```ts
   import { MedplumClient } from '@medplum/core';

   const afiax = new MedplumClient({ baseUrl: 'https://fhir.uat.afiax.africa/' });
   await afiax.startClientLogin(process.env.AFIAX_CLIENT_ID!, process.env.AFIAX_CLIENT_SECRET!);

   const patients = await afiax.searchResources('Patient', { family: 'Test' });
   for (const patient of patients) {
     console.log(patient.id, patient.name?.[0]?.given?.join(' '), patient.name?.[0]?.family);
   }
   ```

3. Run it:

   ```bash
   node index.mts
   ```

   The output lists the ID and name of each matching patient.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| **My account** says that the sandbox is coming soon | Free projects aren't open yet. We email you when they are. |
| The token is `null` | Check the client ID and secret. If you rotated the key and retired the previous secret, use the new one. |
| `401 Unauthorized` | The token is missing or expired. Request another one. |
| `403 Forbidden` | Your key can't do this. A free project's key reads and writes data, but it can't manage users. |
| `429 Too Many Requests` | Wait for the time in the `RateLimit` header. See [Rate limits](/docs/rate-limits). |

## What's next

- Learn how records fit together in [FHIR basics](/docs/fhir-basics).
- Find records with [Search](/docs/search).
- React to changes with [Subscriptions](/docs/subscriptions).
- Plan your launch with [Environments and access](/docs/afiax-cloud/environments-and-access).
