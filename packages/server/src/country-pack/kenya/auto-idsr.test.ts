// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
import { allOk } from '@medplum/core';
import type { FhirResponse } from '@medplum/fhir-router';
import type { Condition, Project } from '@medplum/fhirtypes';
import { maybeAutoTriggerIdsr } from './auto-idsr';
import { vi } from 'vitest';

// Mock the heavy IDSR handler — tests for that logic are in idsr.test.ts
vi.mock('./idsr', () => ({
  handleKenyaIdsrNotification: vi.fn(async () => ({
    status: 'pending',
    correlationId: 'corr-1',
    conditionCode: 'A00',
    conditionDisplay: 'Cholera',
    message: 'Task created',
    notifiedAt: '2026-06-15T00:00:00Z',
  })),
  applyIdsrNotificationExtension: vi.fn((condition: Condition) => condition),
}));

const { handleKenyaIdsrNotification, applyIdsrNotificationExtension } = (await import('./idsr'));

function makeCtx(countryPack = 'kenya'): any {
  return {
    project: {
      resourceType: 'Project',
      id: 'proj-1',
      setting: [{ name: 'countryPack', valueString: countryPack }],
    } as Project,
    profile: { reference: 'Practitioner/dr-1' },
    systemRepo: {
      readResource: vi.fn(async (type: string, id: string) => ({ resourceType: type, id })),
      updateResource: vi.fn(async (r: any) => r),
    },
  };
}

function notifiableCondition(id = 'cond-1'): Condition & { id: string } {
  return {
    resourceType: 'Condition',
    id,
    subject: { reference: 'Patient/p-1' },
    code: {
      coding: [{ system: 'http://id.who.int/icd/release/11/mms', code: '1A00' }],
    },
  };
}

function nonNotifiableCondition(): Condition & { id: string } {
  return {
    resourceType: 'Condition',
    id: 'cond-2',
    subject: { reference: 'Patient/p-1' },
    code: {
      coding: [{ system: 'http://id.who.int/icd/release/11/mms', code: 'CA04' }],
    },
  };
}

function alreadyNotifiedCondition(): Condition & { id: string } {
  return {
    ...notifiableCondition('cond-3'),
    extension: [
      {
        url: 'https://afiax.africa/fhir/StructureDefinition/kenya-idsr-notification',
        extension: [
          { url: 'status', valueCode: 'pending' },
          { url: 'conditionCode', valueString: 'A00' },
          { url: 'notifiedAt', valueDateTime: '2026-06-15T00:00:00Z' },
          { url: 'correlationId', valueString: 'existing-corr' },
        ],
      },
    ],
  };
}

describe('maybeAutoTriggerIdsr', () => {
  beforeEach(() => {
    vi.mocked(handleKenyaIdsrNotification).mockClear();
    vi.mocked(applyIdsrNotificationExtension).mockClear();
  });

  test('does not trigger on GET', () => {
    const ctx = makeCtx();
    const result: FhirResponse = [allOk, notifiableCondition()];
    maybeAutoTriggerIdsr(ctx, 'GET', result);
    expect(handleKenyaIdsrNotification).not.toHaveBeenCalled();
  });

  test('does not trigger for non-Kenya projects', () => {
    const ctx = makeCtx('other');
    const result: FhirResponse = [allOk, notifiableCondition()];
    maybeAutoTriggerIdsr(ctx, 'POST', result);
    expect(handleKenyaIdsrNotification).not.toHaveBeenCalled();
  });

  test('does not trigger for non-notifiable Condition codes', () => {
    const ctx = makeCtx();
    const result: FhirResponse = [allOk, nonNotifiableCondition()];
    maybeAutoTriggerIdsr(ctx, 'POST', result);
    expect(handleKenyaIdsrNotification).not.toHaveBeenCalled();
  });

  test('does not trigger for non-Condition resources', () => {
    const ctx = makeCtx();
    const result: FhirResponse = [allOk, { resourceType: 'Observation', id: 'obs-1' } as any];
    maybeAutoTriggerIdsr(ctx, 'POST', result);
    expect(handleKenyaIdsrNotification).not.toHaveBeenCalled();
  });

  test('does not re-trigger when IDSR extension already present', () => {
    const ctx = makeCtx();
    const result: FhirResponse = [allOk, alreadyNotifiedCondition()];
    maybeAutoTriggerIdsr(ctx, 'POST', result);
    expect(handleKenyaIdsrNotification).not.toHaveBeenCalled();
  });

  test('does not trigger for result with no resource (outcome-only)', () => {
    const ctx = makeCtx();
    const result: FhirResponse = [allOk];
    maybeAutoTriggerIdsr(ctx, 'POST', result);
    expect(handleKenyaIdsrNotification).not.toHaveBeenCalled();
  });

  test('triggers on POST with notifiable Condition', async () => {
    const ctx = makeCtx();
    const result: FhirResponse = [allOk, notifiableCondition()];
    maybeAutoTriggerIdsr(ctx, 'POST', result);
    // Allow the async fire-and-forget to settle
    await new Promise((r) => {
      setTimeout(r, 10);
    });
    expect(handleKenyaIdsrNotification).toHaveBeenCalledWith(
      expect.objectContaining({ condition: notifiableCondition(), correlationId: expect.any(String) })
    );
  });

  test('triggers on PUT (update) with notifiable Condition', async () => {
    const ctx = makeCtx();
    const result: FhirResponse = [allOk, notifiableCondition()];
    maybeAutoTriggerIdsr(ctx, 'PUT', result);
    await new Promise((r) => {
      setTimeout(r, 10);
    });
    expect(handleKenyaIdsrNotification).toHaveBeenCalled();
  });

  test('stamps extension on Condition after successful notification', async () => {
    const ctx = makeCtx();
    const condition = notifiableCondition();
    const result: FhirResponse = [allOk, condition];
    maybeAutoTriggerIdsr(ctx, 'POST', result);
    await new Promise((r) => {
      setTimeout(r, 10);
    });
    expect(ctx.systemRepo.readResource).toHaveBeenCalledWith('Condition', condition.id);
    expect(applyIdsrNotificationExtension).toHaveBeenCalled();
    expect(ctx.systemRepo.updateResource).toHaveBeenCalled();
  });
});
