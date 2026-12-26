---
sidebar_position: 4
description: Connect an EHR that has a FHIR API, sends HL7 v2, or can only export files.
---

# Connect any other EHR

Find the section that fits the system. If more than one does, use the first.

## It has a FHIR API

1. Ask the vendor for the base URL, the FHIR version and how to sign in.
2. Read what it supports:

   ```bash
   curl -s "https://EHR_ADDRESS/metadata" | jq '{fhirVersion, resources: [.rest[0].resource[].type]}'
   ```

3. If it's FHIR R4, start from the [KenyaEMR script](./kenyaemr.mdx). Change the sign-in, the identifier names and the list of measurements.
4. If it's an older version, such as DSTU2 or STU3, the records have a different shape. Convert each one to R4 before you send it.

Vendors often say "FHIR" when they mean one or two kinds of record. The `metadata` page tells you the truth.

## It sends HL7 v2 messages

Many hospital and laboratory systems announce admissions, orders and results as HL7 v2 messages on the local network. The [Afiax Facility Agent](/docs/agent) receives them inside the facility and passes them to Afiax over a secure connection.

1. Ask the vendor which messages it sends. You usually want `ADT` for patients and `ORU` for results.
2. Ask for ten sample messages with made-up patients.
3. Ask [support@afiax.africa](mailto:support@afiax.africa) to set up a Facility Agent for the site.
4. Write a Bot that turns each message into FHIR. Start from [HL7 to FHIR](/docs/bots/hl7-into-fhir).

See [HL7 interfacing](/docs/integration/hl7-interfacing) for [patients and admissions](/docs/integration/hl7-interfacing/adt), and for [orders and results](/docs/integration/hl7-interfacing/orders-and-results).

## It can only export files

Some systems give you a CSV or Excel report, and nothing more. That can still work well.

1. Agree on one export with fixed columns, saved every night to a folder. It needs the system's own patient ID in every row.
2. Turn each row into FHIR. This row:

   ```text
   patient_no,surname,first_name,sex,dob
   1024,Barasa,Nekesa,F,14/03/1988
   ```

   becomes this patient:

   ```json
   {
     "resourceType": "Patient",
     "identifier": [{ "system": "https://YOUR_DOMAIN/ehr/FACILITY_MFL_CODE/patient", "value": "1024" }],
     "name": [{ "family": "Barasa", "given": ["Nekesa"] }],
     "gender": "female",
     "birthDate": "1988-03-14"
   }
   ```

3. Send it with an update that looks for the identifier, so that tonight's file updates last night's patient instead of adding a copy:

   ```bash
   curl -s -X PUT "https://fhir.uat.afiax.africa/fhir/R4/Patient?identifier=https://YOUR_DOMAIN/ehr/FACILITY_MFL_CODE/patient%7C1024" \
     -H "Authorization: Bearer $TOKEN" \
     -H "Content-Type: application/fhir+json" \
     -d @patient.json
   ```

Watch out for these:

- **Dates.** `03/04/1988` is 3 April in Kenya and 4 March in the United States. Excel changes dates by itself, so check a few by hand.
- **Phone and ID numbers.** Excel removes the 0 at the start.
- **Rows that disappear.** A missing patient may be a broken export, not a deleted patient. Never delete because a row is gone.
- **The file itself.** It's a list of patients. Encrypt it, limit who can open the folder, and delete it when it's been sent.

For bigger jobs, see [Building data pipelines](/docs/migration/migration-pipelines).

## It has no API, and the vendor won't help

The facility owns its patients' records, not the vendor. Read the contract together, and ask for an export in writing. Reading the vendor's database directly is a last resort: it can slow the system down, it breaks with each update, and it may go against the contract.

Tell us about the system at [info@afiax.africa](mailto:info@afiax.africa). Others may be asking for the same one.
