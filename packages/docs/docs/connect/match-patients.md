---
sidebar_position: 3
description: Link the same person across two systems without ever mixing up two people.
---

# Match patients safely

The same person can be Wanjiku Kamau in one system and Mary Wanjiku in another. Two different people can share a name, a village and a year of birth. If you join the wrong two records, a clinician may give someone the wrong medicine.

**When you aren't sure, keep the records apart.** A duplicate is untidy. A wrong match is dangerous.

## Keep three kinds of number apart

| Number | Use it to |
| --- | --- |
| The other system's own ID | Update the same record each time you sync. Always store it with an address that names the facility. |
| A national number, such as a National ID or Client Registry number | Suggest that two records are the same person |
| A programme number, such as a CCC number | Nothing outside that programme. It gives away a diagnosis. |

Afiax uses these addresses for national numbers in Kenya:

| Number | `system` |
| --- | --- |
| National ID | `https://afiax.africa/kenya/identifier/national-id` |
| Passport | `https://afiax.africa/kenya/identifier/passport-number` |
| Client Registry number | `https://afiax.africa/kenya/identifier/client-registry-id` |

## How to match

1. **Look for the other system's ID first.** If you sent this record before, update it. The [KenyaEMR script](./kenyaemr.mdx) does only this step, so it never joins two people.
2. **Look for the national number.** If one record has the same number, compare the date of birth and sex too. If all three agree, suggest a match.
3. **Let a person decide.** Show both records side by side to a records officer. Keep a note of who decided, and why.
4. **Never match on name and phone alone.** Families share phones, and SIM cards change hands.

Take special care with:

- **Children.** They often use a parent's ID number or phone.
- **Twins.** They share a surname, a date of birth, an address and a parent.
- **Dates of birth like 1 January.** Many are guesses.
- **People without an ID.** Refugees and many young people don't have one. Your app must still work for them.

For how to store and review possible duplicates, see [Patient deduplication](/docs/fhir-datastore/patient-deduplication).

## Try to break it

Before you go live, create these made-up patients in both systems, and check what happens:

- Twins with the same surname and phone
- A mother and a baby registered with her ID number
- One person registered twice, with their names in a different order
- Two people with the same name and year of birth

None of them may end up joined without a person deciding.
