// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import {
  allOk,
  badRequest,
  forbidden,
  getProjectSettingString,
  getReferenceString,
  normalizeErrorString,
  Operator,
} from '@medplum/core';
import type { ProjectMembership, ProjectSetting, Reference, User } from '@medplum/fhirtypes';
import type { Request, Response } from 'express';
import { Router } from 'express';
import { body, validationResult } from 'express-validator';
import { setPassword } from '../auth/setpassword';
import { getAuthenticatedContext } from '../context';
import {
  getAfyaLinkToken,
  getKenyaAfyaLinkCredentials,
  searchAfyaLinkClientRegistry,
  searchAfyaLinkFacility,
  searchAfyaLinkPractitioner,
} from '../country-pack/kenya/afyalink';
import { ensureKenyaStaffRoles } from '../country-pack/kenya/staff-roles';
import { invalidRequest, sendOutcome } from '../fhir/outcomes';
import { authenticateRequest } from '../oauth/middleware';
import { getUserByEmailInProject } from '../oauth/utils';
import { createBotHandler, createBotValidator } from './bot';
import { createClientHandler, createClientValidator } from './client';
import { inviteHandler, inviteValidator } from './invite';
import { verifyProjectAdmin } from './utils';

export const projectAdminRouter = Router();
projectAdminRouter.use(authenticateRequest);
projectAdminRouter.use(verifyProjectAdmin);

// POST to /admin/projects/setpassword
// to force set a User password associated to the project by the project admin.
projectAdminRouter.post(
  '/setpassword',
  [
    body('email').isEmail().withMessage('Valid email address is required'),
    body('password').isLength({ min: 8 }).withMessage('Invalid password, must be at least 8 characters'),
  ],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      sendOutcome(res, invalidRequest(errors));
      return;
    }

    const ctx = getAuthenticatedContext();
    const projectId = ctx.project.id;
    if (!projectId) {
      sendOutcome(res, badRequest('Project not found'));
      return;
    }

    const user = await getUserByEmailInProject(req.body.email, projectId);
    if (!user) {
      sendOutcome(res, badRequest('User not found'));
      return;
    }

    await setPassword(user, req.body.password as string);
    sendOutcome(res, allOk);
  }
);

projectAdminRouter.post('/:projectId/bot', createBotValidator, createBotHandler);
projectAdminRouter.post('/:projectId/client', createClientValidator, createClientHandler);
projectAdminRouter.post('/:projectId/invite', inviteValidator, inviteHandler);

/**
 * Handles requests to "/admin/projects/{projectId}"
 * Returns project metadata and a list of members.
 */
projectAdminRouter.get('/:projectId', async (req: Request, res: Response) => {
  const project = getAuthenticatedContext().project;
  return res.status(200).json({
    project: {
      id: project.id,
      name: project.name,
      setting: project.setting,
      secret: project.secret,
      site: project.site,
    },
  });
});

projectAdminRouter.post('/:projectId/settings', async (req: Request, res: Response) => {
  const ctx = getAuthenticatedContext();
  const result = await ctx.repo.updateResource({
    ...ctx.project,
    setting: req.body,
  });

  res.json(result);
});

projectAdminRouter.post('/:projectId/secrets', async (req: Request, res: Response) => {
  const ctx = getAuthenticatedContext();
  const result = await ctx.repo.updateResource({
    ...ctx.project,
    secret: req.body,
  });

  res.json(result);
});

projectAdminRouter.post('/:projectId/kenya/afyalink/test', async (req: Request, res: Response) => {
  const ctx = getAuthenticatedContext();

  if (getProjectSettingString(ctx.project, 'countryPack') !== 'kenya') {
    sendOutcome(res, badRequest('Kenya country pack is not enabled for this project'));
    return;
  }

  try {
    const project = {
      ...ctx.project,
      // Draft secrets from the form, to test before saving. getKenyaAfyaLinkCredentials never pairs them
      // with Afiax's system secrets, so a made-up base URL cannot receive Afiax's client secret.
      secret: Array.isArray(req.body) ? (req.body as ProjectSetting[]) : ctx.project.secret,
    };
    const credentials = getKenyaAfyaLinkCredentials(project);
    await getAfyaLinkToken(credentials, { forceRefresh: true });
    res.json({
      ok: true,
      message: `Kenya HIE authentication succeeded for ${credentials.baseUrl}`,
      baseUrl: credentials.baseUrl,
    });
  } catch (err) {
    sendOutcome(res, badRequest(normalizeErrorString(err)));
  }
});

projectAdminRouter.post('/:projectId/kenya/afyalink/facility-lookup', async (req: Request, res: Response) => {
  const ctx = getAuthenticatedContext();

  if (getProjectSettingString(ctx.project, 'countryPack') !== 'kenya') {
    sendOutcome(res, badRequest('Kenya country pack is not enabled for this project'));
    return;
  }

  const facilityCode = String(req.body?.facilityCode ?? '').trim();
  if (!facilityCode) {
    sendOutcome(res, badRequest('facilityCode is required'));
    return;
  }

  try {
    const credentials = getKenyaAfyaLinkCredentials(ctx.project);
    const result = await searchAfyaLinkFacility(credentials, facilityCode);
    res.json({
      ok: true,
      baseUrl: credentials.baseUrl,
      facilityCode,
      result,
    });
  } catch (err) {
    sendOutcome(res, badRequest(normalizeErrorString(err)));
  }
});

projectAdminRouter.post('/:projectId/kenya/afyalink/practitioner-lookup', async (req: Request, res: Response) => {
  const ctx = getAuthenticatedContext();

  if (getProjectSettingString(ctx.project, 'countryPack') !== 'kenya') {
    sendOutcome(res, badRequest('Kenya country pack is not enabled for this project'));
    return;
  }

  const identificationType = String(req.body?.identificationType ?? '')
    .trim()
    .toUpperCase();
  const identificationNumber = String(req.body?.identificationNumber ?? '').trim();
  if (!identificationType || !identificationNumber) {
    sendOutcome(res, badRequest('identificationType and identificationNumber are required'));
    return;
  }

  try {
    const credentials = getKenyaAfyaLinkCredentials(ctx.project);
    const result = await searchAfyaLinkPractitioner(credentials, identificationType, identificationNumber);
    res.json({
      ok: true,
      baseUrl: credentials.baseUrl,
      identificationType,
      identificationNumber,
      result,
    });
  } catch (err) {
    sendOutcome(res, badRequest(normalizeErrorString(err)));
  }
});

projectAdminRouter.post('/:projectId/kenya/afyalink/patient-lookup', async (req: Request, res: Response) => {
  const ctx = getAuthenticatedContext();

  if (getProjectSettingString(ctx.project, 'countryPack') !== 'kenya') {
    sendOutcome(res, badRequest('Kenya country pack is not enabled for this project'));
    return;
  }

  const identificationType = String(req.body?.identificationType ?? '').trim();
  const identificationNumber = String(req.body?.identificationNumber ?? '').trim();
  if (!identificationType || !identificationNumber) {
    sendOutcome(res, badRequest('identificationType and identificationNumber are required'));
    return;
  }

  try {
    const credentials = getKenyaAfyaLinkCredentials(ctx.project);
    const result = await searchAfyaLinkClientRegistry(credentials, identificationType, identificationNumber);
    res.json({
      ok: true,
      baseUrl: credentials.baseUrl,
      identificationType,
      identificationNumber,
      result,
    });
  } catch (err) {
    sendOutcome(res, badRequest(normalizeErrorString(err)));
  }
});

// POST to /admin/projects/:projectId/kenya/staff-roles
// creates or updates the Kenya staff-role menus (UserConfiguration) and AccessPolicies, and lists them
// with their references for the invite page's Role picker.
projectAdminRouter.post('/:projectId/kenya/staff-roles', async (_req: Request, res: Response) => {
  const ctx = getAuthenticatedContext();
  if (getProjectSettingString(ctx.project, 'countryPack') !== 'kenya') {
    sendOutcome(res, badRequest('Kenya country pack is not enabled for this project'));
    return;
  }
  const roles = await ensureKenyaStaffRoles(ctx.repo);
  res.json(
    roles.map(({ role, userConfiguration, accessPolicy }) => ({
      code: role.code,
      display: role.display,
      description: role.description,
      admin: !!role.admin,
      userConfiguration,
      accessPolicy,
    }))
  );
});

projectAdminRouter.post('/:projectId/sites', async (req: Request, res: Response) => {
  const ctx = getAuthenticatedContext();
  const result = await ctx.repo.updateResource({
    ...ctx.project,
    site: req.body,
  });
  res.json(result);
});

projectAdminRouter.get('/:projectId/members/:membershipId', async (req: Request, res: Response) => {
  const ctx = getAuthenticatedContext();
  const membershipId = req.params.membershipId as string;
  const membership = await ctx.repo.readResource<ProjectMembership>('ProjectMembership', membershipId);
  if (membership.project?.reference !== getReferenceString(ctx.project)) {
    sendOutcome(res, forbidden);
    return;
  }
  res.json(membership);
});

projectAdminRouter.post('/:projectId/members/:membershipId', async (req: Request, res: Response) => {
  const ctx = getAuthenticatedContext();
  const membershipId = req.params.membershipId as string;
  const membership = await ctx.repo.readResource<ProjectMembership>('ProjectMembership', membershipId);
  if (membership.project?.reference !== getReferenceString(ctx.project)) {
    sendOutcome(res, forbidden);
    return;
  }
  const resource = req.body;
  if (resource?.resourceType !== 'ProjectMembership' || resource.id !== membershipId) {
    sendOutcome(res, forbidden);
    return;
  }
  const result = await ctx.repo.updateResource(resource);
  res.json(result);
});

projectAdminRouter.delete('/:projectId/members/:membershipId', async (req: Request, res: Response) => {
  const ctx = getAuthenticatedContext();
  const membershipId = req.params.membershipId as string;
  const membership = await ctx.repo.readResource<ProjectMembership>('ProjectMembership', membershipId);
  if (membership.project?.reference !== getReferenceString(ctx.project)) {
    sendOutcome(res, forbidden);
    return;
  }

  if (ctx.project.owner?.reference === membership.user?.reference) {
    sendOutcome(res, badRequest('Cannot delete the owner of the project'));
    return;
  }

  const systemRepo = ctx.systemRepo;
  const user = await systemRepo.readReference<User>(membership.user as Reference<User>);

  // Check if the user is project-scoped (has a project field matching the current project)
  if (user.project?.reference === getReferenceString(ctx.project)) {
    // Wrap search and delete operations in a transaction
    await systemRepo.withTransaction(async () => {
      // Check if there are other ProjectMemberships for this user
      // (search before deleting to get accurate count)
      const otherMemberships = await systemRepo.searchResources<ProjectMembership>({
        resourceType: 'ProjectMembership',
        filters: [
          {
            code: 'user',
            operator: Operator.EQUALS,
            value: getReferenceString(user),
          },
        ],
        count: 2,
      });

      // Delete the ProjectMembership
      await systemRepo.deleteResource('ProjectMembership', membershipId);

      // Delete the User resource if it's project-scoped and this was their only membership
      // (project-scoped users should only have memberships in one project)
      if (otherMemberships.length === 1 && otherMemberships[0].id === membershipId) {
        await systemRepo.deleteResource('User', user.id);
      }
    });
  } else {
    // User is not project-scoped, just delete the ProjectMembership
    await ctx.repo.deleteResource('ProjectMembership', membershipId);
  }

  sendOutcome(res, allOk);
});
