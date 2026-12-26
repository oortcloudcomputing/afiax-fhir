---
sidebar_position: 2
---

# Create a free project

To build on Afiax FHIR, create a free project from your Oortcloud account. Oortcloud hosts the project and gives you an
API key for it.

:::caution

Don't sign up for development work at `app.afiax.africa`. That's the production environment, which holds real patient
data.

:::

## Create the project

1. Go to [Create an Oortcloud account](https://account.oortcloudcomputing.co.ke/signup?for=me&uses=developer), and enter the code that
   we email to you.
2. Make sure that **Developer sandbox** is selected, and finish signing up.
3. On **My account**, find **Developer sandbox**, and then click **Create my sandbox**.

Your account then shows the FHIR base URL, token URL, client ID, client secret, and project ID.

## What a project is

A [project](/docs/access/projects) is an isolated set of [FHIR resources](/docs/fhir-basics#storing-data-resources).
Resources can [reference](/docs/fhir-basics#linking-data-references) only other resources in the same project, and your
API key works only in your project.

## What your API key can do

- It reads and writes the data in your project.
- It can't add users or change who has access.

Some tutorials ask you to sign in to the Afiax Admin App as a project administrator. A free project's API key doesn't
give you that access.

## Rotate your API key

1. On **My account**, click **Rotate key**.
2. Update your app to use the new secret. The previous secret keeps working for now.
3. Click **Retire previous secret**.

## What's next

- Make your first API calls in the [quickstart](/docs/quickstart).
- When your app is ready for real patients, see
  [Environments and access](/docs/afiax-cloud/environments-and-access#move-to-production).
