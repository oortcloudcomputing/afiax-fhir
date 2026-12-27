// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
import type { KenyaShaClaimsCredentialMode, KenyaShaClaimsEnvironment } from '@medplum/core';
import {
  getKenyaShaClaimsCredentialMode,
  getKenyaShaClaimsEnvironment,
  KenyaShaClaimsSecretNames,
  normalizeErrorString,
} from '@medplum/core';
import type { Bundle, ClaimResponse, Project } from '@medplum/fhirtypes';
import { SignJWT } from 'jose';
import fetch from 'node-fetch';
import { outboundOptions, trimTrailingSlashes } from '../../util/outbound';

const KenyaShaClaimsBaseUrl = {
  uat: 'https://qa-mis.apeiro-digital.com',
  production: 'https://fhir.sha.go.ke',
} as const;

// Indexed on the Medplum Claim after submission so SHA callbacks can find it via identifier search.
export const KenyaShaBundleIdIdentifierSystem = 'https://afiax.africa/kenya/identifier/sha-bundle-id';

export interface KenyaShaClaimsCredentials {
  readonly baseUrl: string;
  /** True only when Afiax chose `baseUrl`; otherwise requests to it are limited to the public internet. */
  readonly afiaxAddress?: boolean;
  readonly accessKey: string;
  readonly secretKey: string;
  readonly callbackUrl?: string;
}

export interface KenyaShaClaimsSubmissionResponse {
  readonly submissionEndpoint: string;
  readonly statusTrackingEndpoint: string;
  readonly responseStatusCode: number;
  readonly rawResponse: string;
  readonly parsedResponse?: unknown;
}

export interface KenyaShaClaimStatusResponse {
  readonly statusEndpoint: string;
  readonly responseStatusCode: number;
  readonly rawResponse: string;
  readonly parsedResponse?: unknown;
  readonly claimResponse?: ClaimResponse;
  readonly claimState?: string;
  readonly message?: string;
}

function getProjectSecret(project: Project, name: string): string | undefined {
  return project.secret?.find((entry) => entry.name === name)?.valueString?.trim() || undefined;
}

function getProjectSystemSecret(project: Project, name: string): string | undefined {
  return project.systemSecret?.find((entry) => entry.name === name)?.valueString?.trim() || undefined;
}

/**
 * Where one SHA connection takes its base URL and keys from. A connection never mixes the two: Afiax's
 * system secrets are only ever sent to the base URL in the system secrets (or SHA's built-in URL), so a
 * project admin who sets `kenyaShaClaimsBaseUrl` cannot make the server sign requests to their host
 * with Afiax's keys.
 */
type KenyaShaSecretSource = 'tenant' | 'system';

function getKenyaShaSecretSource(project: Project, credentialMode: KenyaShaClaimsCredentialMode): KenyaShaSecretSource {
  if (credentialMode === 'afiax-managed') {
    return 'system';
  }
  // Tenant-managed: the tenant's own connection when it holds its own secret key, otherwise Afiax's.
  return getProjectSecret(project, KenyaShaClaimsSecretNames.secretKey) ? 'tenant' : 'system';
}

function getSourceSecret(project: Project, name: string, source: KenyaShaSecretSource): string | undefined {
  return source === 'system' ? getProjectSystemSecret(project, name) : getProjectSecret(project, name);
}

function requireSourceSecret(
  project: Project,
  name: string,
  source: KenyaShaSecretSource,
  credentialMode: KenyaShaClaimsCredentialMode
): string {
  const value = getSourceSecret(project, name, source);
  if (!value) {
    throw new Error(
      credentialMode === 'afiax-managed'
        ? `Missing required Afiax-managed Kenya SHA secret: ${name}`
        : `Missing required Kenya SHA secret: ${name}`
    );
  }
  return value;
}

export function getKenyaShaClaimsBaseUrl(
  project: Project,
  credentialMode: KenyaShaClaimsCredentialMode = getKenyaShaClaimsCredentialMode(project),
  environment: KenyaShaClaimsEnvironment = getKenyaShaClaimsEnvironment(project)
): string {
  const source = getKenyaShaSecretSource(project, credentialMode);
  const explicitBaseUrl = getSourceSecret(project, KenyaShaClaimsSecretNames.baseUrl, source);
  if (explicitBaseUrl) {
    return trimTrailingSlashes(explicitBaseUrl);
  }

  return KenyaShaClaimsBaseUrl[environment];
}

export function hasKenyaShaClaimsCredentials(project: Project): boolean {
  const credentialMode = getKenyaShaClaimsCredentialMode(project);
  const source = getKenyaShaSecretSource(project, credentialMode);
  return !!(
    getSourceSecret(project, KenyaShaClaimsSecretNames.accessKey, source) &&
    getSourceSecret(project, KenyaShaClaimsSecretNames.secretKey, source)
  );
}

export function getKenyaShaClaimsCredentials(project: Project): KenyaShaClaimsCredentials {
  const credentialMode = getKenyaShaClaimsCredentialMode(project);
  const environment = getKenyaShaClaimsEnvironment(project);
  const source = getKenyaShaSecretSource(project, credentialMode);
  return {
    baseUrl: getKenyaShaClaimsBaseUrl(project, credentialMode, environment),
    ...(source === 'system' ? { afiaxAddress: true } : {}),
    accessKey: requireSourceSecret(project, KenyaShaClaimsSecretNames.accessKey, source, credentialMode),
    secretKey: requireSourceSecret(project, KenyaShaClaimsSecretNames.secretKey, source, credentialMode),
    callbackUrl: getSourceSecret(project, KenyaShaClaimsSecretNames.callbackUrl, source),
  };
}

export async function getKenyaShaClaimsToken(
  credentials: KenyaShaClaimsCredentials,
  nowSeconds = Math.floor(Date.now() / 1000)
): Promise<string> {
  return new SignJWT({ key: credentials.accessKey })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuedAt(nowSeconds)
    .setExpirationTime(nowSeconds + 60)
    .sign(new TextEncoder().encode(credentials.secretKey));
}

function tryParseJson(rawResponse: string): unknown {
  if (!rawResponse.trim()) {
    return undefined;
  }

  try {
    return JSON.parse(rawResponse);
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function getStringValue(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed || undefined;
}

function getClaimStateFromExtension(extension: unknown): string | undefined {
  if (!isRecord(extension)) {
    return undefined;
  }

  const url = getStringValue(extension.url);
  if (!url?.toLowerCase().includes('claim-state')) {
    return undefined;
  }

  return (
    getStringValue(extension.valueCode) ??
    getStringValue(extension.valueString) ??
    (isRecord(extension.valueCoding)
      ? (getStringValue(extension.valueCoding.code) ?? getStringValue(extension.valueCoding.display))
      : undefined) ??
    (isRecord(extension.valueCodeableConcept) ? getStringValue(extension.valueCodeableConcept.text) : undefined)
  );
}

function getClaimStateFromClaimResponse(claimResponse: ClaimResponse | undefined): string | undefined {
  if (!claimResponse) {
    return undefined;
  }

  for (const extension of claimResponse.extension ?? []) {
    const claimState = getClaimStateFromExtension(extension);
    if (claimState) {
      return claimState;
    }
  }

  return claimResponse.outcome ? String(claimResponse.outcome) : undefined;
}

function getClaimStateFromParsedResponse(parsedResponse: unknown): string | undefined {
  if (!isRecord(parsedResponse)) {
    return undefined;
  }

  const directValue =
    getStringValue(parsedResponse.claim_state) ??
    getStringValue(parsedResponse.claimState) ??
    getStringValue(parsedResponse.claim_status) ??
    getStringValue(parsedResponse.claimStatus) ??
    getStringValue(parsedResponse.status);
  if (directValue) {
    return directValue;
  }

  const nestedMessage = isRecord(parsedResponse.message) ? parsedResponse.message : undefined;
  if (!nestedMessage) {
    return undefined;
  }

  return (
    getStringValue(nestedMessage.claim_state) ??
    getStringValue(nestedMessage.claimState) ??
    getStringValue(nestedMessage.claim_status) ??
    getStringValue(nestedMessage.claimStatus) ??
    getStringValue(nestedMessage.status)
  );
}

function findClaimResponseInParsedResponse(parsedResponse: unknown): ClaimResponse | undefined {
  if (!isRecord(parsedResponse)) {
    return undefined;
  }

  if (parsedResponse.resourceType === 'ClaimResponse') {
    return parsedResponse as unknown as ClaimResponse;
  }

  if (parsedResponse.resourceType === 'Bundle' && Array.isArray(parsedResponse.entry)) {
    for (const entry of parsedResponse.entry) {
      if (isRecord(entry) && isRecord(entry.resource) && entry.resource.resourceType === 'ClaimResponse') {
        return entry.resource as unknown as ClaimResponse;
      }
    }
  }

  return undefined;
}

function getClaimStatusMessage(parsedResponse: unknown, claimResponse: ClaimResponse | undefined): string | undefined {
  if (claimResponse?.disposition) {
    return claimResponse.disposition;
  }

  if (isRecord(parsedResponse)) {
    return getStringValue(parsedResponse.message) ?? getStringValue(parsedResponse.status);
  }

  return undefined;
}

export async function submitKenyaShaClaimBundle(
  credentials: KenyaShaClaimsCredentials,
  bundle: Bundle,
  bundleId: string
): Promise<KenyaShaClaimsSubmissionResponse> {
  const submissionEndpoint = `${credentials.baseUrl}/v1/shr-med/bundle`;
  const statusTrackingEndpoint = `${credentials.baseUrl}/v1/shr-med/claim-status?claim_id=${encodeURIComponent(bundleId)}`;
  const token = await getKenyaShaClaimsToken(credentials);

  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json, application/fhir+json',
    'Content-Type': 'application/fhir+json',
  };
  // TODO(dha-verify): confirm SHA's preferred callback URL delivery mechanism (header vs. query param).
  if (credentials.callbackUrl) {
    headers['X-Callback-Url'] = credentials.callbackUrl;
  }

  const response = await fetch(submissionEndpoint, {
    ...outboundOptions(credentials),
    method: 'POST',
    headers,
    body: JSON.stringify(bundle),
  });

  const rawResponse = await response.text();

  if (!response.ok) {
    throw new Error(`Kenya SHA claim submission failed (${response.status}): ${rawResponse}`);
  }

  return {
    submissionEndpoint,
    statusTrackingEndpoint,
    responseStatusCode: response.status,
    rawResponse,
    parsedResponse: tryParseJson(rawResponse),
  };
}

export async function checkKenyaShaClaimStatus(
  credentials: KenyaShaClaimsCredentials,
  claimId: string
): Promise<KenyaShaClaimStatusResponse> {
  const statusEndpoint = `${credentials.baseUrl}/v1/shr-med/claim-status?claim_id=${encodeURIComponent(claimId)}`;
  const token = await getKenyaShaClaimsToken(credentials);

  const response = await fetch(statusEndpoint, {
    ...outboundOptions(credentials),
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json, application/fhir+json',
    },
  });

  const rawResponse = await response.text();
  if (!response.ok) {
    throw new Error(`Kenya SHA claim status failed (${response.status}): ${rawResponse}`);
  }

  const parsedResponse = tryParseJson(rawResponse);
  const claimResponse = findClaimResponseInParsedResponse(parsedResponse);
  const claimState = getClaimStateFromClaimResponse(claimResponse) ?? getClaimStateFromParsedResponse(parsedResponse);

  return {
    statusEndpoint,
    responseStatusCode: response.status,
    rawResponse,
    parsedResponse,
    claimResponse,
    claimState,
    message: getClaimStatusMessage(parsedResponse, claimResponse),
  };
}

export function normalizeKenyaShaClaimsError(err: unknown): string {
  return `Kenya SHA claim submission failed: ${normalizeErrorString(err)}`;
}
