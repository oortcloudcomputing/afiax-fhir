// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
//
// Client for the Kenya National Health Terminology Service (KNHTS, https://nhts.dha.go.ke).
// KNHTS is an Open Concept Lab (OCL) instance run by the DHA; its public API serves the national
// sources: WHO ICD-11 (diagnoses), ICHI (interventions), LOINC (laboratory), MOH-PPB HPT (health
// products) and the MOH-KENYA interface terminologies (encounter types, coverage, claims, ...).

import { getConfig } from '../../config/loader';

export const KnhtsDefaultBaseUrl = 'https://ilm-hie.dha.go.ke/ocl';

/** A KNHTS source, addressed by its OCL owner and source id. */
export interface KnhtsSource {
  readonly owner: string;
  readonly source: string;
}

export const KnhtsSources = {
  icd11: { owner: 'WHO', source: 'ICD-11' },
  icd10: { owner: 'WHO', source: 'ICD-10-WHO' },
  ichi: { owner: 'WHO', source: 'ICHI' },
  icf: { owner: 'WHO', source: 'ICF' },
  icdO3: { owner: 'WHO', source: 'ICD-O-3' },
  loinc: { owner: 'Regenstrief', source: 'LOINC' },
  healthProducts: { owner: 'MOH-PPB', source: 'HPT' },
  investigations: { owner: 'MOH-PPB', source: 'Investigations' },
  shaInterventions: { owner: 'MOH-KENYA', source: 'BenefitsAndInterventions' },
  documentTypes: { owner: 'MOH-KENYA', source: 'document-types' },
  encounterTypes: { owner: 'MOH-KENYA', source: 'ORG-00001-SRC-027' },
  allergyCodes: { owner: 'MOH-KENYA', source: 'ORG-00001-SRC-012' },
  patientIdentifiers: { owner: 'MOH-KENYA', source: 'ORG-00001-SRC-016' },
  practitionerRoles: { owner: 'MOH-KENYA', source: 'ORG-00001-SRC-036' },
  claimTypes: { owner: 'MOH-KENYA', source: 'ORG-00001-SRC-037' },
  counties: { owner: 'MOH-KENYA', source: 'ORG-00001-SRC-018' },
} as const satisfies Record<string, KnhtsSource>;

export type KnhtsLookupResult =
  | {
      readonly status: 'found';
      readonly display: string | undefined;
      readonly retired: boolean;
      /** The concept's extra fields, e.g. SHA tariffs by facility level (level_3_tariff). */
      readonly extras?: Readonly<Record<string, unknown>>;
    }
  | { readonly status: 'not-found' }
  | { readonly status: 'unavailable'; readonly reason: string };

const FOUND_TTL_MS = 24 * 60 * 60 * 1000;
const NOT_FOUND_TTL_MS = 60 * 60 * 1000;
const TIMEOUT_MS = 3000;
const SEARCH_TIMEOUT_MS = 15_000;
const MAX_CACHE_ENTRIES = 20_000;

const cache = new Map<string, { result: KnhtsLookupResult; expires: number }>();

export function getKnhtsBaseUrl(): string {
  return (tryGetConfig()?.knhtsBaseUrl || KnhtsDefaultBaseUrl).replace(/\/$/, '');
}

/**
 * KNHTS validation is on by default whenever server configuration is loaded (it is turned off in
 * the test configuration); code running without configuration (isolated unit tests) skips it.
 * @returns True when KNHTS lookups should be made.
 */
export function isKnhtsValidationEnabled(): boolean {
  const config = tryGetConfig();
  return !!config && config.knhtsValidation !== false;
}

function tryGetConfig(): ReturnType<typeof getConfig> | undefined {
  try {
    return getConfig();
  } catch {
    return undefined;
  }
}

/**
 * Looks up a concept in a KNHTS source. Results are cached (found 24 h, not found 1 h); outages
 * are never cached and are reported as 'unavailable' so callers can decide not to block on them.
 * @param source - The KNHTS source.
 * @param code - The concept code.
 * @param fetchFn - Fetch implementation (for tests).
 * @returns The lookup result.
 */
export async function lookupKnhtsConcept(
  source: KnhtsSource,
  code: string,
  fetchFn: typeof fetch = fetch
): Promise<KnhtsLookupResult> {
  const key = `${source.owner}/${source.source}/${code}`;
  const now = Date.now();
  const cached = cache.get(key);
  if (cached && cached.expires > now) {
    return cached.result;
  }

  const url = `${getKnhtsBaseUrl()}/orgs/${encodeURIComponent(source.owner)}/sources/${encodeURIComponent(
    source.source
  )}/concepts/${encodeURIComponent(code)}/`;

  let result: KnhtsLookupResult;
  try {
    const response = await fetchFn(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 404) {
      result = { status: 'not-found' };
    } else if (!response.ok) {
      return { status: 'unavailable', reason: `KNHTS returned HTTP ${response.status}` };
    } else {
      const body = (await response.json()) as {
        id?: string;
        display_name?: string;
        retired?: boolean;
        extras?: Record<string, unknown>;
      };
      result =
        body.id === code
          ? {
              status: 'found',
              display: body.display_name,
              retired: body.retired === true,
              extras: body.extras ?? undefined,
            }
          : { status: 'not-found' };
    }
  } catch (err) {
    return { status: 'unavailable', reason: err instanceof Error ? err.message : String(err) };
  }

  if (cache.size >= MAX_CACHE_ENTRIES) {
    cache.clear();
  }
  cache.set(key, { result, expires: now + (result.status === 'found' ? FOUND_TTL_MS : NOT_FOUND_TTL_MS) });
  return result;
}

/** Clears the lookup cache (tests). */
export function clearKnhtsCache(): void {
  cache.clear();
}

/** A concept returned by a KNHTS search. */
export interface KnhtsSearchResult {
  readonly code: string;
  readonly display: string;
  readonly extras?: Record<string, unknown>;
}

export interface KnhtsSearchOptions {
  readonly count?: number;
  /** Keep only concepts whose extras match, e.g. { domain: 'Laboratory' } for KNHTS Investigations. */
  readonly extras?: Record<string, string>;
  /** Keep only concepts whose code starts with one of these prefixes (e.g. "GE" for HPT generics). */
  readonly codePrefixes?: readonly string[];
  readonly fetchFn?: typeof fetch;
}

/**
 * Searches a KNHTS source by text. Retired concepts are left out.
 * @param source - The KNHTS source.
 * @param query - The search text.
 * @param options - Filters and result count.
 * @returns The matching concepts.
 */
export async function searchKnhtsConcepts(
  source: KnhtsSource,
  query: string,
  options: KnhtsSearchOptions = {}
): Promise<KnhtsSearchResult[]> {
  const count = Math.min(Math.max(options.count ?? 20, 1), 50);
  const filtered = !!options.extras || !!options.codePrefixes;
  const params = new URLSearchParams({ q: query, limit: String(filtered ? 100 : count), verbose: 'true' });
  const url = `${getKnhtsBaseUrl()}/orgs/${encodeURIComponent(source.owner)}/sources/${encodeURIComponent(
    source.source
  )}/concepts/?${params}`;
  const response = await (options.fetchFn ?? fetch)(url, {
    headers: { Accept: 'application/json' },
    // KNHTS search is slow at busy times; the pickers wait up to 15 seconds
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`KNHTS search failed: HTTP ${response.status}`);
  }
  const concepts = (await response.json()) as {
    id: string;
    display_name?: string;
    retired?: boolean;
    extras?: Record<string, unknown>;
  }[];
  return concepts
    .filter((c) => !c.retired)
    .filter((c) => !options.codePrefixes || options.codePrefixes.some((p) => c.id.startsWith(p)))
    .filter((c) => !options.extras || Object.entries(options.extras).every(([k, v]) => c.extras?.[k] === v))
    .filter((c) => c.extras?.status !== 'RETIRED')
    .slice(0, count)
    .map((c) => ({ code: c.id, display: c.display_name ?? c.id, extras: c.extras }));
}

/** How long a KNHTS search answer is reused. */
const SEARCH_CACHE_MS = 24 * 60 * 60 * 1000;
const searchCache = new Map<string, { at: number; results: KnhtsSearchResult[] }>();
/** Every concept KNHTS has returned, per source, for searching while KNHTS is down. */
const seenConcepts = new Map<string, Map<string, KnhtsSearchResult>>();

export interface KnhtsCachedSearch {
  readonly results: KnhtsSearchResult[];
  /** True when KNHTS did not answer and the results come from concepts seen before. */
  readonly offline: boolean;
}

/**
 * Searches KNHTS, reusing answers for a day. When KNHTS does not answer, searches the concepts it
 * returned before (so a national outage does not stop prescribing); throws only when there are none.
 * @param source - The KNHTS source.
 * @param query - The search text.
 * @param options - Filters and result count.
 * @returns The results, and whether they came from the offline copy.
 */
export async function searchKnhtsConceptsCached(
  source: KnhtsSource,
  query: string,
  options: KnhtsSearchOptions = {}
): Promise<KnhtsCachedSearch> {
  const sourceKey = `${source.owner}/${source.source}|${JSON.stringify(options.extras ?? {})}|${(options.codePrefixes ?? []).join(',')}`;
  const key = `${sourceKey}|${query.toLowerCase()}|${options.count ?? 20}`;
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.at < SEARCH_CACHE_MS && !options.fetchFn) {
    return { results: hit.results, offline: false };
  }
  try {
    const results = await searchKnhtsConcepts(source, query, options);
    searchCache.set(key, { at: Date.now(), results });
    const seen = seenConcepts.get(sourceKey) ?? new Map<string, KnhtsSearchResult>();
    results.forEach((r) => seen.set(r.code, r));
    seenConcepts.set(sourceKey, seen);
    return { results, offline: false };
  } catch (err) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const offline = [...(seenConcepts.get(sourceKey)?.values() ?? [])]
      .filter((c) => words.every((w) => c.display.toLowerCase().includes(w) || c.code.toLowerCase().includes(w)))
      .slice(0, options.count ?? 20);
    if (offline.length > 0) {
      return { results: offline, offline: true };
    }
    throw err;
  }
}
