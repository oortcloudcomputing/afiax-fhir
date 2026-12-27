// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { badRequest, createReference, getCountryPackCatalogEntry } from '@medplum/core';
import type { Login, ProjectMembership, Reference, User } from '@medplum/fhirtypes';
import type { Request, Response } from 'express';
import { body } from 'express-validator';
import { getConfig } from '../config/loader';
import { createProject } from '../fhir/operations/projectinit';
import { sendOutcome } from '../fhir/outcomes';
import { getGlobalSystemRepo } from '../fhir/repo';
import { makeValidationMiddleware } from '../util/validator';

export interface NewProjectRequest {
  readonly login: string;
  readonly projectName: string;
  readonly countryPack?: string;
}

export const newProjectValidator = makeValidationMiddleware([
  body('login').isUUID().withMessage('Login ID is required.'),
  body('projectName').isLength({ min: 4, max: 72 }).withMessage('Project name must be between 4 and 72 characters'),
  body('countryPack')
    .optional({ values: 'falsy' })
    .custom((value: string) => !!getCountryPackCatalogEntry(value))
    .withMessage('Invalid country pack'),
]);

/**
 * Handles a HTTP request to /auth/newproject.
 * Requires a partial login.
 * Creates a Project, Profile, ProjectMembership, and default ClientApplication.
 * @param req - The HTTP request.
 * @param res - The HTTP response.
 */
export async function newProjectHandler(req: Request, res: Response): Promise<void> {
  if (getConfig().registerEnabled === false) {
    // Explicitly check for "false" because the config value may be undefined.
    // Existing accounts can reach this step with projectId "new", so closing /auth/newuser is not enough.
    sendOutcome(res, badRequest('Registration is disabled'));
    return;
  }

  const systemRepo = getGlobalSystemRepo();
  const login = await systemRepo.readResource<Login>('Login', req.body.login);

  if (login.membership) {
    sendOutcome(res, badRequest('Login already has a membership'));
    return;
  }

  const projectName = req.body.projectName;
  const countryPack = req.body.countryPack || undefined;
  const user = await systemRepo.readReference<User>(login.user as Reference<User>);
  const { membership } = await createProject(projectName, user, { countryPack });

  // Set the membership on the login
  const updatedLogin = await systemRepo.updateResource<Login>({
    ...login,
    membership: createReference(membership as ProjectMembership),
  });

  res.status(200).json({
    login: updatedLogin.id,
    code: updatedLogin.code,
  });
}
