---
sidebar_position: 5
description: Let patients record their blood sugar at home, with a chart that their clinician can use.
---

# Add a health measure

In this guide, you add blood sugar to the health record. Patients can then record their readings between clinic days, and their clinician sees the trend.

![The blood sugar page, with a chart and a reading of 6.4 mmol/L](/img/my-afiax/sugar.webp)

## Add it

Open `src/pages/health-record/Measurement.data.ts`, and add this to `measurementsMeta`, after `blood-pressure`:

```ts
'blood-sugar': {
  id: 'blood-sugar',
  code: '15074-8',
  title: 'Blood Sugar',
  description: 'The amount of sugar in your blood, from a finger-prick meter or a laboratory test.',
  chartDatasets: [
    {
      label: 'Blood Sugar',
      unit: 'mmol/L',
      ucum: 'mmol/L',
      backgroundColor,
      borderColor,
    },
  ],
},
```

That's the whole change. The menu link, the form, the chart and the table come from this one entry.

## Try it

1. Run `npm run dev:offline`.
2. Open **Health Record**, and then click **Blood Sugar**.
3. Click **Add Measurement**, enter `6.4`, and then click **Add**.

The reading appears in the table and on the chart.

## Why the codes matter

`15074-8` is a [LOINC](https://loinc.org/) code. It tells every other system that this number is glucose in the blood, measured in mmol/L. Without it, 6.4 is only a number.

| Setting | What it's for |
| --- | --- |
| `code` | The LOINC code. Look codes up at [loinc.org](https://loinc.org/). |
| `unit` | The unit that patients see. |
| `ucum` | The same unit in [UCUM](https://ucum.org/), which computers read. |

Kenyan laboratories report blood sugar in mmol/L. Meters bought elsewhere may use mg/dL, so check the unit before you copy a code from another country's app. The two have different LOINC codes.

## Before patients use it

- Don't tell patients that a reading is good or bad unless a clinician has approved the limits and the wording. Advice like that can also change how your app is regulated.
- Readings that patients add are saved as `preliminary`, so clinicians can tell them apart from readings taken at the facility.
- The facility's access policy must let patients create an `Observation`. Ask [support](mailto:support@afiax.africa) if saving fails with `Forbidden`.

## What's next

[Add a page](./add-a-page.mdx).
