// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
import type { Claim, ClaimResponse, Task } from '@medplum/fhirtypes';
import { KenyaShaBundleIdIdentifierSystem, getKenyaShaClaimsToken } from './sha';
import { handleKenyaShaCallback } from './sha-callback-handler';
import type { Mock } from 'vitest';
import { vi } from 'vitest';

vi.mock('../../fhir/repo', () => ({
  getGlobalSystemRepo: vi.fn(),
  getProjectSystemRepo: vi.fn(),
}));

vi.mock('./sync-to-erpnext', () => ({
  syncErpNextShaPayment: vi.fn().mockResolvedValue(undefined),
  syncErpNextInvoice: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('./sha', async () => ({
  ...(await vi.importActual('./sha')),
  getKenyaShaClaimsCredentials: vi.fn(() => ({ baseUrl: 'https://sha.example', accessKey: 'ak', secretKey: 'sk' })),
  checkKenyaShaClaimStatus: vi.fn(),
}));

vi.mock('../../logger', () => ({
  globalLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { getGlobalSystemRepo, getProjectSystemRepo } = (await import('../../fhir/repo')) as any;

const { checkKenyaShaClaimStatus }: { checkKenyaShaClaimStatus: Mock } = (await import('./sha')) as any;
const { syncErpNextShaPayment }: { syncErpNextShaPayment: Mock } = (await import('./sync-to-erpnext')) as any;

const PROJECT_ID = 'project-sha-1';
const BUNDLE_ID = 'sha-bundle-uuid-001';
const SECRET_KEY = 'test-sha-secret-key';

const baseProject = {
  resourceType: 'Project',
  id: PROJECT_ID,
  secret: [
    { name: 'kenyaShaClaimsAccessKey', valueString: 'ak' },
    { name: 'kenyaShaClaimsSecretKey', valueString: SECRET_KEY },
  ],
};

const baseClaim: Claim & { id: string } = {
  resourceType: 'Claim',
  id: 'claim-sha-001',
  status: 'active',
  type: { text: 'Institutional' },
  use: 'claim',
  patient: { reference: 'Patient/p1' },
  created: '2026-06-20',
  provider: { reference: 'Organization/org-1' },
  insurer: { reference: 'Organization/sha' },
  priority: { text: 'normal' },
  insurance: [{ sequence: 1, focal: true, coverage: { reference: 'Coverage/cov-1' } }],
  identifier: [{ system: KenyaShaBundleIdIdentifierSystem, value: BUNDLE_ID }],
};

function makeSystemRepo(
  claim: Claim | undefined,
  existingClaimResponse: ClaimResponse | undefined = undefined
): Record<'readResource' | 'searchOne' | 'search' | 'createResource' | 'updateResource', Mock> {
  return {
    readResource: vi.fn(async () => baseProject),
    searchOne: vi.fn(async ({ resourceType }: { resourceType: string }) => {
      if (resourceType === 'Claim') {
        return claim;
      }
      if (resourceType === 'ClaimResponse') {
        return existingClaimResponse;
      }
      return undefined;
    }),
    search: vi.fn(async () => ({
      resourceType: 'Bundle',
      entry: [],
    })),
    createResource: vi.fn(async (r: unknown) => ({ ...(r as object), id: 'cr-1' })),
    updateResource: vi.fn(async (r: unknown) => r),
  };
}

/**
 * Builds the Authorization header for a callback signed the way SHA signs callbacks.
 * @returns The Bearer Authorization header value.
 */
async function signedAuth(): Promise<string> {
  return `Bearer ${await getKenyaShaClaimsToken({ baseUrl: '', accessKey: 'ak', secretKey: SECRET_KEY })}`;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('handleKenyaShaCallback', () => {
  test('creates ClaimResponse and returns adjudicated on Payment Approved callback', async () => {
    const systemRepo = makeSystemRepo(baseClaim);
    getGlobalSystemRepo.mockReturnValue(systemRepo);
    getProjectSystemRepo.mockResolvedValue(systemRepo);

    const result = await handleKenyaShaCallback(
      PROJECT_ID,
      { bundleId: BUNDLE_ID, claim_state: 'Payment Approved', message: 'Claim ready for payment' },
      await signedAuth()
    );

    expect(result.ok).toBe(true);
    expect(result.status).toBe('adjudicated');
    expect(result.bundleId).toBe(BUNDLE_ID);
    expect(result.claimState).toBe('Payment Approved');
    expect(result.claimId).toBe('claim-sha-001');
    expect(result.claimResponseId).toBe('cr-1');
    expect(systemRepo.createResource).toHaveBeenCalledWith(
      expect.objectContaining({
        resourceType: 'ClaimResponse',
        request: { reference: 'Claim/claim-sha-001' },
        preAuthRef: BUNDLE_ID,
      })
    );
  });

  test('returns rejected status on rejection callback', async () => {
    const systemRepo = makeSystemRepo(baseClaim);
    getGlobalSystemRepo.mockReturnValue(systemRepo);
    getProjectSystemRepo.mockResolvedValue(systemRepo);

    const result = await handleKenyaShaCallback(
      PROJECT_ID,
      { bundleId: BUNDLE_ID, claim_state: 'Rejected', message: 'Claim rejected by SHA' },
      await signedAuth()
    );

    expect(result.ok).toBe(true);
    expect(result.status).toBe('rejected');
  });

  test('returns in-review status on review callback', async () => {
    const systemRepo = makeSystemRepo(baseClaim);
    getGlobalSystemRepo.mockReturnValue(systemRepo);
    getProjectSystemRepo.mockResolvedValue(systemRepo);

    const result = await handleKenyaShaCallback(
      PROJECT_ID,
      { bundleId: BUNDLE_ID, claim_state: 'Under Review' },
      await signedAuth()
    );

    expect(result.ok).toBe(true);
    expect(result.status).toBe('in-review');
  });

  test('returns ignored when bundleId is missing from callback', async () => {
    const systemRepo = makeSystemRepo(baseClaim);
    getGlobalSystemRepo.mockReturnValue(systemRepo);
    getProjectSystemRepo.mockResolvedValue(systemRepo);

    const result = await handleKenyaShaCallback(PROJECT_ID, { claim_state: 'Approved' }, undefined);

    expect(result.ok).toBe(true);
    expect(result.status).toBe('ignored');
  });

  test('returns ignored when no Claim matches the bundleId', async () => {
    const systemRepo = makeSystemRepo(undefined);
    getGlobalSystemRepo.mockReturnValue(systemRepo);
    getProjectSystemRepo.mockResolvedValue(systemRepo);

    const result = await handleKenyaShaCallback(
      PROJECT_ID,
      { bundleId: 'unknown-bundle-id', claim_state: 'Approved' },
      await signedAuth()
    );

    expect(result.ok).toBe(true);
    expect(result.status).toBe('ignored');
    expect(result.message).toContain('unknown-bundle-id');
  });

  test('returns ignored on empty or non-object body', async () => {
    const systemRepo = makeSystemRepo(undefined);
    getGlobalSystemRepo.mockReturnValue(systemRepo);

    const result = await handleKenyaShaCallback(PROJECT_ID, null, undefined);

    expect(result.ok).toBe(false);
    expect(result.status).toBe('ignored');
  });

  test('returns error when project does not exist', async () => {
    const globalRepo = {
      readResource: vi.fn(async () => {
        throw new Error('Not found');
      }),
    };
    getGlobalSystemRepo.mockReturnValue(globalRepo);

    const result = await handleKenyaShaCallback('nonexistent-project', { bundleId: BUNDLE_ID }, undefined);

    expect(result.ok).toBe(false);
    expect(result.status).toBe('error');
    expect(result.message).toContain('nonexistent-project');
  });

  test('rejects invalid JWT when secretKey is configured', async () => {
    const systemRepo = makeSystemRepo(baseClaim);
    getGlobalSystemRepo.mockReturnValue(systemRepo);

    const result = await handleKenyaShaCallback(
      PROJECT_ID,
      { bundleId: BUNDLE_ID, claim_state: 'Approved' },
      'Bearer invalid.jwt.token'
    );

    expect(result.ok).toBe(false);
    expect(result.status).toBe('error');
    expect(result.message).toContain('Invalid SHA callback JWT');
  });

  test('accepts a valid JWT signed with the project secretKey', async () => {
    const systemRepo = makeSystemRepo(baseClaim);
    getGlobalSystemRepo.mockReturnValue(systemRepo);
    getProjectSystemRepo.mockResolvedValue(systemRepo);

    const validToken = await getKenyaShaClaimsToken({ baseUrl: '', accessKey: 'ak', secretKey: SECRET_KEY });

    const result = await handleKenyaShaCallback(
      PROJECT_ID,
      { bundleId: BUNDLE_ID, claim_state: 'Payment Approved' },
      `Bearer ${validToken}`
    );

    expect(result.ok).toBe(true);
    expect(result.status).toBe('adjudicated');
  });

  test('rejects a JWT when no secretKey is configured', async () => {
    const projectWithoutSecret = { ...baseProject, secret: [{ name: 'kenyaShaClaimsAccessKey', valueString: 'ak' }] };
    const systemRepo = { ...makeSystemRepo(baseClaim), readResource: vi.fn(async () => projectWithoutSecret) };
    getGlobalSystemRepo.mockReturnValue(systemRepo);

    const result = await handleKenyaShaCallback(
      PROJECT_ID,
      { bundleId: BUNDLE_ID, claim_state: 'Payment Approved' },
      await signedAuth()
    );

    expect(result.ok).toBe(false);
    expect(result.message).toContain('Invalid SHA callback JWT');
    expect(systemRepo.createResource).not.toHaveBeenCalled();
  });

  test('applies the SHA claim-status API result, not the body, for an unsigned callback', async () => {
    const systemRepo = makeSystemRepo(baseClaim);
    getGlobalSystemRepo.mockReturnValue(systemRepo);
    getProjectSystemRepo.mockResolvedValue(systemRepo);
    checkKenyaShaClaimStatus.mockResolvedValue({ claimState: 'Rejected', message: 'Claim rejected by SHA' });

    const result = await handleKenyaShaCallback(
      PROJECT_ID,
      { bundleId: BUNDLE_ID, claim_state: 'Payment Approved', message: 'forged' },
      undefined
    );

    expect(checkKenyaShaClaimStatus).toHaveBeenCalledWith(expect.anything(), BUNDLE_ID);
    expect(result.ok).toBe(true);
    expect(result.status).toBe('rejected');
    expect(result.message).toBe('Claim rejected by SHA');
    expect(syncErpNextShaPayment).not.toHaveBeenCalled();
  });

  test('makes no changes when an unsigned callback cannot be verified with SHA', async () => {
    const systemRepo = makeSystemRepo(baseClaim);
    getGlobalSystemRepo.mockReturnValue(systemRepo);
    getProjectSystemRepo.mockResolvedValue(systemRepo);
    checkKenyaShaClaimStatus.mockRejectedValue(new Error('SHA unavailable'));

    const result = await handleKenyaShaCallback(
      PROJECT_ID,
      { bundleId: BUNDLE_ID, claim_state: 'Payment Approved' },
      undefined
    );

    expect(result.ok).toBe(false);
    expect(result.status).toBe('error');
    expect(systemRepo.createResource).not.toHaveBeenCalled();
    expect(systemRepo.updateResource).not.toHaveBeenCalled();
    expect(syncErpNextShaPayment).not.toHaveBeenCalled();
  });

  test('updates open Tasks linked to the Claim', async () => {
    const openTask: Task & { id: string } = {
      resourceType: 'Task',
      id: 'task-sha-1',
      status: 'requested',
      intent: 'order',
      focus: { reference: 'Claim/claim-sha-001' },
    };

    const systemRepo = {
      ...makeSystemRepo(baseClaim),
      search: vi.fn(async ({ resourceType }: { resourceType: string }) => {
        if (resourceType === 'Task') {
          return { resourceType: 'Bundle', entry: [{ resource: openTask }] };
        }
        return { resourceType: 'Bundle', entry: [] };
      }),
    };
    getGlobalSystemRepo.mockReturnValue(systemRepo);
    getProjectSystemRepo.mockResolvedValue(systemRepo);

    await handleKenyaShaCallback(
      PROJECT_ID,
      { bundleId: BUNDLE_ID, claim_state: 'Payment Approved' },
      await signedAuth()
    );

    expect(systemRepo.updateResource).toHaveBeenCalledWith(
      expect.objectContaining({
        resourceType: 'Task',
        id: 'task-sha-1',
        status: 'completed',
        businessStatus: { text: 'adjudicated' },
      })
    );
  });

  test('handles FHIR ClaimResponse at root of callback body, using FHIR outcome for status', async () => {
    const systemRepo = makeSystemRepo(baseClaim);
    getGlobalSystemRepo.mockReturnValue(systemRepo);
    getProjectSystemRepo.mockResolvedValue(systemRepo);

    // SHA sends a bare ClaimResponse; bundleId arrives via the claim_id field (not the FHIR .status).
    const result = await handleKenyaShaCallback(
      PROJECT_ID,
      {
        resourceType: 'ClaimResponse',
        claim_id: BUNDLE_ID,
        status: 'active',
        type: { text: 'Institutional' },
        use: 'claim',
        patient: { reference: 'Patient/p1' },
        created: '2026-06-20',
        insurer: { reference: 'Organization/sha' },
        outcome: 'complete',
        disposition: 'Approved for payment',
      },
      await signedAuth()
    );

    expect(result.ok).toBe(true);
    expect(result.status).toBe('adjudicated');
  });
});
