---
sidebar_position: 2
description: Get My Afiax running on your computer, offline or with a demo patient.
---

# Run My Afiax on your computer

By the end of this page, My Afiax is running on your computer and you're signed in as a made-up patient.

## Before you begin

- [Node.js](https://nodejs.org/) 22.18 or later, and [Git](https://git-scm.com/)
- About 3 GB of free disk space
- Wi-Fi or a good data bundle for the first install. The code alone is about 75 MB, and the packages are much larger. You only do this once.

## Install it

1. Get the code. `--depth 1` skips the history, which keeps the download small:

   ```bash
   git clone --depth 1 --branch kenya https://github.com/oortcloudcomputing/afiax-fhir
   cd afiax-fhir
   ```

2. Install the packages:

   ```bash
   npm ci
   ```

3. Build the parts that My Afiax uses. This takes a few minutes:

   ```bash
   npx turbo run build --filter=foomedical^...
   ```

The app is in the `examples/foomedical` folder. It keeps the name of Foo Medical, the open source sample that it grew from.

## Work offline

```bash
cd examples/foomedical
npm run dev:offline
```

Your browser opens My Afiax as **Achieng Otieno**, a made-up patient in Kisumu. Her record is held in your browser's memory, so this mode needs no server, no account and no internet. It keeps working when the power or the network goes. Reload the page to start again with a clean record.

To open one page directly, add its address after `#`, such as `http://localhost:3000/offline.html#/health-record/vitals`.

Achieng's record is in `src/offline/client.ts`. When you build a feature, add the records that it needs there.

## Use the demo patient on a real server

```bash
npm run dev:demo
```

This signs you in to the public demo patient on the Afiax test server. Use it to check that your feature works against a real server.

:::caution

Everyone shares the demo patient, and anyone can see what you save. Never type real names, phone numbers or health details.

:::

## Use patients of your own

A [free project](/docs/tutorials/register) gives you an API key, which is for servers. To sign in to My Afiax as a patient in your own project, email [support@afiax.africa](mailto:support@afiax.africa) with your project ID, and ask for a test patient.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| `Failed to resolve import "@medplum/..."` | Run the build command in step 3 of **Install it**. |
| `Port 3000 is in use` | Close the other app, or stop it with `Ctrl+C` in its terminal. |
| The demo sign-in fails | Check your internet connection, and then try again. The test server may be down for maintenance. |
| `npm ci` stops because the network dropped | Run it again. It reuses what it already downloaded. |

:::warning

Don't use plain `npm run dev` until you've set `MEDPLUM_BASE_URL`. Without it, the app points at the production server, which holds real patients.

:::

## What's next

[Find your way around the code](./how-it-works.md).
