---
sidebar_position: 3
sidebar_label: Import sample patients
---

# Import sample patients

An empty project is hard to build on. This page gives you two made-up patients at a made-up clinic in Kisumu:

- **Wanjiku Kamau**, who is managing diabetes. She has blood sugar and blood pressure readings, and a prescription.
- **Baraka Otieno**, a toddler with a vaccine and a weight.

## Before you begin

[Create a free project](./register.md), and [get an access token](/docs/quickstart#get-an-access-token). You need `$TOKEN` from that page.

## Import them

1. [Download `sample-patients.json`](pathname:///samples/sample-patients.json).
2. Send it to your project:

   ```bash
   curl -s -X POST https://fhir.uat.afiax.africa/fhir/R4 \
     -H "Authorization: Bearer $TOKEN" \
     -H "Content-Type: application/fhir+json" \
     -d @sample-patients.json | jq -r '.entry[].response.status'
   ```

   Each line shows `201` for a new record.

You can run it again at any time. It updates the same records and doesn't make copies.

## See what you have

List Wanjiku's blood sugar readings, oldest first:

```bash
curl -s "https://fhir.uat.afiax.africa/fhir/R4/Observation?subject:Patient.family=Kamau&code=15074-8&_sort=date" \
  -H "Authorization: Bearer $TOKEN" | jq '.entry[].resource | {date: .effectiveDateTime, value: .valueQuantity.value}'
```

## What's next

- Change the file to match your own idea. Each record has an `identifier` that you choose.
- [Show these readings in an app](/docs/my-afiax/add-a-measure).
