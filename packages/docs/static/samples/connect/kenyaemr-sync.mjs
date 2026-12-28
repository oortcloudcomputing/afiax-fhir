// Copies new and changed patients and vital signs from KenyaEMR (OpenMRS) to Afiax FHIR.
// Run it on a computer inside the facility: it only makes outgoing connections.
//   node kenyaemr-sync.mjs --dry-run    counts what it would send, and sends nothing
//   node kenyaemr-sync.mjs              sends it
import { readFile, rename, writeFile } from 'node:fs/promises';

const { env } = process;
const dryRun = process.argv.includes('--dry-run');
const emrUrl = need('EMR_BASE_URL').replace(/\/$/, ''); // for example http://localhost:8080/openmrs/ws/fhir2/R4
const emrAuth = 'Basic ' + Buffer.from(`${need('EMR_USER')}:${need('EMR_PASSWORD')}`).toString('base64');
const afiaxUrl = need('AFIAX_BASE_URL').replace(/\/$/, ''); // for example https://fhir.uat.afiax.africa
const source = need('SOURCE_SYSTEM').replace(/\/$/, ''); // your own URL for this facility's records
const stateFile = env.STATE_FILE ?? 'kenyaemr-sync-state.json';

// Identifiers to send, by their name in KenyaEMR. Anything not listed stays in KenyaEMR, including
// the Unique Patient Number (CCC number), which shows that a person is in HIV care.
const identifierSystems = {
  'OpenMRS ID': `${source}/openmrs-id`,
  'National ID': 'https://afiax.africa/kenya/identifier/national-id',
  'CR Number': 'https://afiax.africa/kenya/identifier/client-registry-id',
};

// Measurements to send: the LOINC code in KenyaEMR, and the LOINC code that Afiax apps show.
const SYSTOLIC = '8480-6';
const DIASTOLIC = '8462-4';
const measurements = {
  [SYSTOLIC]: SYSTOLIC,
  [DIASTOLIC]: DIASTOLIC,
  '29463-7': '29463-7', // weight
  '3141-9': '29463-7', // weight, measured
  '8302-2': '8302-2', // height
  '8310-5': '8310-5', // temperature
  '8867-4': '8867-4', // heart rate
};

function need(name) {
  if (!env[name]) {
    console.error(`Set ${name} first.`);
    process.exit(1);
  }
  return env[name];
}

async function call(url, authorization, options = {}) {
  for (let attempt = 1; ; attempt++) {
    let response;
    try {
      response = await fetch(url, {
        ...options,
        headers: { Authorization: authorization, Accept: 'application/fhir+json', ...options.headers },
        signal: AbortSignal.timeout(60_000),
      });
    } catch (err) {
      if (attempt === 5) {
        throw err;
      }
    }
    if (response?.ok) {
      return response.json();
    }
    // Wait and try again when the line drops or a server is busy. Any other answer is a real error.
    if (response && (![429, 502, 503, 504].includes(response.status) || attempt === 5)) {
      throw new Error(`${options.method ?? 'GET'} ${new URL(url).pathname} answered ${response.status}`);
    }
    await new Promise((done) => setTimeout(done, 1000 * 2 ** attempt));
  }
}

/** Reads every page of a search in KenyaEMR. */
async function* readEmr(resourceType, since) {
  let url = `${emrUrl}/${resourceType}?_count=50${since ? `&_lastUpdated=ge${since}` : ''}`;
  while (url) {
    const page = await call(url, emrAuth);
    for (const entry of page.entry ?? []) {
      if (entry.resource?.resourceType === resourceType) {
        yield entry.resource;
      }
    }
    // Keep our own address, in case OpenMRS answers with an internal host name
    const next = page.link?.find((link) => link.relation === 'next')?.url;
    const { pathname, search } = new URL(next ?? emrUrl, emrUrl);
    url = next && `${emrUrl}${pathname.split('/ws/fhir2/R4')[1] ?? ''}${search}`;
  }
}

let afiaxAuth;
let signedInAt = 0;
async function signInToAfiax() {
  const response = await fetch(`${afiaxUrl}/oauth2/token`, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: need('AFIAX_CLIENT_ID'),
      client_secret: need('AFIAX_CLIENT_SECRET'),
    }),
  });
  if (!response.ok) {
    throw new Error(`Afiax sign-in answered ${response.status}`);
  }
  afiaxAuth = `Bearer ${(await response.json()).access_token}`;
  signedInAt = Date.now();
}

/** Creates the record in Afiax, or updates it if this KenyaEMR record was sent before. */
async function send(resource) {
  if (Date.now() - signedInAt > 30 * 60_000) {
    await signInToAfiax(); // A token lasts one hour, and a first run can take longer
  }
  const { system, value } = resource.identifier[0];
  const query = new URLSearchParams({ identifier: `${system}|${value}` });
  return call(`${afiaxUrl}/fhir/R4/${resource.resourceType}?${query}`, afiaxAuth, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/fhir+json' },
    body: JSON.stringify(resource),
  });
}

function toAfiaxPatient(patient) {
  const identifier = [{ system: `${source}/patient`, value: patient.id }];
  for (const item of patient.identifier ?? []) {
    const system = identifierSystems[item.type?.text];
    if (system && item.value) {
      identifier.push({ system, value: item.value });
    }
  }
  return {
    resourceType: 'Patient',
    identifier,
    active: patient.active,
    name: patient.name?.map(({ use, family, given }) => ({ use, family, given })),
    gender: patient.gender,
    birthDate: patient.birthDate,
    telecom: patient.telecom?.map(({ value }) => ({ system: 'phone', value })),
  };
}

const loincOf = (observation) =>
  observation.code?.coding?.find((coding) => coding.system === 'http://loinc.org' && measurements[coding.code])?.code;

/** Turns KenyaEMR observations into Afiax ones, and joins each pair of blood pressure readings. */
function toAfiaxObservations(observations, patientIds) {
  const pressures = new Map();
  const result = [];
  for (const observation of observations) {
    const base = {
      resourceType: 'Observation',
      identifier: [{ system: `${source}/observation`, value: observation.id }],
      status: observation.status,
      subject: { reference: `Patient/${patientIds.get(emrPatientOf(observation))}` },
      effectiveDateTime: observation.effectiveDateTime,
    };
    const code = measurements[loincOf(observation)];
    if (code !== SYSTOLIC && code !== DIASTOLIC) {
      result.push({ ...base, code: loinc(code), valueQuantity: observation.valueQuantity });
      continue;
    }
    const key = [emrPatientOf(observation), observation.encounter?.reference, observation.effectiveDateTime].join();
    const pair = pressures.get(key) ?? {};
    pair[code] = { base, value: observation.valueQuantity };
    pressures.set(key, pair);
  }
  for (const pair of pressures.values()) {
    if (pair[SYSTOLIC] && pair[DIASTOLIC]) {
      result.push({
        ...pair[SYSTOLIC].base,
        code: loinc('85354-9'),
        // My Afiax reads the lower number first
        component: [DIASTOLIC, SYSTOLIC].map((code) => ({ code: loinc(code), valueQuantity: pair[code].value })),
      });
    }
  }
  return result;
}

const loinc = (code) => ({ coding: [{ system: 'http://loinc.org', code }] });
const emrPatientOf = (observation) => observation.subject?.reference?.split('/').pop();

async function main() {
  const state = await readFile(stateFile, 'utf8').then(JSON.parse, () => ({}));
  const startedAt = Date.now();
  if (!dryRun) {
    await signInToAfiax();
  }

  const patientIds = new Map(); // KenyaEMR ID to Afiax ID
  let patients = 0;
  async function sendPatient(patient) {
    patientIds.set(patient.id, dryRun ? 'dry-run' : (await send(toAfiaxPatient(patient))).id);
    patients++;
  }
  for await (const patient of readEmr('Patient', state.since)) {
    await sendPatient(patient);
  }

  const wanted = [];
  for await (const observation of readEmr('Observation', state.since)) {
    if (loincOf(observation) && observation.valueQuantity && emrPatientOf(observation)) {
      wanted.push(observation);
    }
  }
  for (const id of new Set(wanted.map(emrPatientOf))) {
    if (!patientIds.has(id)) {
      await sendPatient(await call(`${emrUrl}/Patient/${id}`, emrAuth));
    }
  }
  const observations = toAfiaxObservations(wanted, patientIds);
  if (!dryRun) {
    for (const observation of observations) {
      await send(observation);
    }
    // Next time, start 10 minutes before this run, so that nothing saved during the run is missed.
    // Sending a record twice is safe: it updates the same one.
    await writeFile(`${stateFile}.new`, JSON.stringify({ since: new Date(startedAt - 600_000).toISOString() }));
    await rename(`${stateFile}.new`, stateFile);
  }
  // Counts only: never write patient details to a log
  console.log(`${dryRun ? 'Would send' : 'Sent'} ${patients} patients and ${observations.length} measurements.`);
}

main().catch((err) => {
  console.error(`Stopped: ${err.message}. Nothing is lost: the next run starts from the same point.`);
  process.exit(1);
});
