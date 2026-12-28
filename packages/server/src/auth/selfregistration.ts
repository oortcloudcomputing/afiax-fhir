// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
// Afiax: a project can close open self-registration (ADR-025 §2). My Afiax projects set
// Project.setting "selfRegistration" = false: patients sign up only through afiax-services, which
// checks the phone number by SMS first and then invites them. Without this, /auth/newuser +
// /auth/newpatient (or Google sign-in with createUser) would let anyone make an account in the
// project without the phone check, and could pre-create a User that a later invite would reuse.
import { badRequest, isGone, isNotFound, isUUID, OperationOutcomeError } from '@medplum/core';
import type { Project } from '@medplum/fhirtypes';
import { getGlobalSystemRepo } from '../fhir/repo';

export const SelfRegistrationSetting = 'selfRegistration';

/**
 * Whether a project accepts accounts made by the open sign-up routes.
 * @param project - The project.
 * @returns False only when the project's "selfRegistration" setting is false.
 */
export function isSelfRegistrationOpen(project: Project): boolean {
  const setting = project.setting?.find((s) => s.name === SelfRegistrationSetting);
  return setting?.valueBoolean !== false;
}

/**
 * Throws when the project named by an open sign-up request does not accept self-registration.
 * Requests without a project (practitioners making their own project) are not affected.
 * @param projectId - The project the new account would belong to.
 */
export async function assertSelfRegistrationOpen(projectId: string | undefined): Promise<void> {
  if (!projectId || !isUUID(projectId)) {
    return;
  }
  let project: Project;
  try {
    project = await getGlobalSystemRepo().readResource<Project>('Project', projectId);
  } catch (err) {
    if (err instanceof OperationOutcomeError && (isNotFound(err.outcome) || isGone(err.outcome))) {
      // The caller answers for missing and deleted projects alike, so that IDs of other projects can't be probed
      return;
    }
    throw err;
  }
  if (!isSelfRegistrationOpen(project)) {
    throw new OperationOutcomeError(badRequest('Sign up in the My Afiax app'));
  }
}
