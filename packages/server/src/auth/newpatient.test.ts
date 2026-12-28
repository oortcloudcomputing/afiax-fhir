// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { badRequest, createReference, Operator, resolveId } from '@medplum/core';
import type { Login, Patient, ProjectMembership } from '@medplum/fhirtypes';
import { randomUUID } from 'crypto';
import express from 'express';
import request from 'supertest';
import { vi } from 'vitest';
import { initApp, shutdownApp } from '../app';
import { loadTestConfig } from '../config/loader';
import { getGlobalSystemRepo, getProjectSystemRepo } from '../fhir/repo';
import { setupRecaptchaMock, withTestContext } from '../test.setup';
import { registerNew } from './register';

const fetchMock = vi.spyOn(globalThis, 'fetch');
const app = express();

describe('New patient', () => {
  beforeAll(async () => {
    const config = await loadTestConfig();
    await initApp(app, config);
  });

  afterAll(async () => {
    await shutdownApp();
  });

  beforeEach(async () => {
    fetchMock.mockClear();
    setupRecaptchaMock(true);
  });

  test('Patient registration', async () => {
    const systemRepo = getGlobalSystemRepo();

    // Register as Christina
    const res1 = await request(app)
      .post('/auth/newuser')
      .type('json')
      .send({
        firstName: 'Christina',
        lastName: 'Smith',
        email: `christina${randomUUID()}@example.com`,
        password: 'password!@#',
        recaptchaToken: 'xyz',
        codeChallenge: 'xyz',
        codeChallengeMethod: 'plain',
      });
    expect(res1).toHaveStatus(200);

    const res2 = await request(app).post('/auth/newproject').type('json').send({
      login: res1.body.login,
      projectName: 'Christina Project',
    });
    expect(res2).toHaveStatus(200);

    const res3 = await request(app).post('/oauth2/token').type('form').send({
      grant_type: 'authorization_code',
      code: res2.body.code,
      code_verifier: 'xyz',
    });
    expect(res3).toHaveStatus(200);

    const projectId = resolveId(res3.body.project) as string;

    // Enable open registration. New projects already have a Patient entry in defaultAccessPolicies.
    await withTestContext(async () => {
      await systemRepo.patchResource('Project', projectId, [
        { op: 'add', path: '/setting', value: [{ name: 'openPatientRegistration', valueBoolean: true }] },
      ]);
    });

    // Register as a patient in the new project
    const res4 = await request(app)
      .post('/auth/newuser')
      .type('json')
      .send({
        projectId,
        firstName: 'Peggy',
        lastName: 'Patient',
        email: `peggy${randomUUID()}@example.com`,
        password: 'password!@#',
        recaptchaToken: 'xyz',
        codeChallenge: 'xyz',
        codeChallengeMethod: 'plain',
      });
    expect(res4).toHaveStatus(200);

    // Try to use the login for a different project
    // (This should fail)
    const res4b = await request(app).post('/auth/newpatient').type('json').send({
      login: res4.body.login,
      projectId: randomUUID(),
    });
    expect(res4b).toHaveStatus(400);
    expect(res4b.body).toMatchObject(badRequest('Invalid project'));

    const res5 = await request(app).post('/auth/newpatient').type('json').send({
      login: res4.body.login,
      projectId: projectId,
    });
    expect(res5).toHaveStatus(200);
    expect(res5.body.code).toBeDefined();

    // Try to reuse the login
    // (This should fail)
    const res6 = await request(app).post('/auth/newpatient').type('json').send({
      login: res4.body.login,
      projectId,
    });
    expect(res6).toHaveStatus(400);

    // Try to register as a patient without a login
    // (This should fail)
    const res7 = await request(app).post('/auth/newpatient').type('json').send({
      projectId,
    });
    expect(res7).toHaveStatus(400);

    // Get the Patient
    const res8 = await request(app)
      .get(`/fhir/R4/Patient`)
      .set('Authorization', 'Bearer ' + res3.body.access_token);
    expect(res8).toHaveStatus(200);

    const patient = res8.body.entry[0].resource as Patient;

    // Get the ProjectMembership
    const membershipBundle = await systemRepo.search({
      resourceType: 'ProjectMembership',
      filters: [{ code: 'profile', operator: Operator.EQUALS, value: 'Patient/' + patient.id }],
    });
    expect(membershipBundle).toBeDefined();
    expect(membershipBundle.entry).toBeDefined();
    expect(membershipBundle.entry).toHaveLength(1);

    // Create an observation for the new patient
    const res9 = await request(app)
      .post(`/fhir/R4/Observation`)
      .set('Authorization', 'Bearer ' + res3.body.access_token)
      .type('json')
      .send({
        resourceType: 'Observation',
        status: 'final',
        code: { text: 'test' },
        subject: createReference(patient),
      });
    expect(res9).toHaveStatus(201);

    // Create an observation for a different patient
    const res10 = await request(app)
      .post(`/fhir/R4/Observation`)
      .set('Authorization', 'Bearer ' + res3.body.access_token)
      .type('json')
      .send({
        resourceType: 'Observation',
        status: 'final',
        code: { text: 'test' },
        subject: { reference: randomUUID() },
      });
    expect(res10).toHaveStatus(201);

    // Login as the patient
    const res11 = await request(app).post('/oauth2/token').type('form').send({
      grant_type: 'authorization_code',
      code: res5.body.code,
      code_verifier: 'xyz',
    });
    expect(res11).toHaveStatus(200);

    // Make sure that the patient can only access their observations
    const res12 = await request(app)
      .get(`/fhir/R4/Observation`)
      .set('Authorization', 'Bearer ' + res11.body.access_token);
    expect(res12).toHaveStatus(200);
    expect(res12.body.entry).toHaveLength(1);
    expect(res12.body.entry[0].resource.id).toStrictEqual(res9.body.id);
  });

  test('Uses legacy defaultPatientAccessPolicy when defaultAccessPolicies has no Patient entry', async () => {
    const { project } = await withTestContext(() =>
      registerNew({
        firstName: 'Owner',
        lastName: 'Owner',
        projectName: 'Legacy Policy',
        email: `owner${randomUUID()}@example.com`,
        password: 'password!@#',
      })
    );
    const legacyPolicy = project.defaultAccessPolicies?.find((p) => p.profileType === 'Patient')?.accessPolicy;
    expect(legacyPolicy).toBeDefined();

    await withTestContext(async () => {
      const systemRepo = getGlobalSystemRepo();
      await systemRepo.updateResource({
        ...project,
        defaultAccessPolicies: project.defaultAccessPolicies?.filter((p) => p.profileType !== 'Patient'),
        defaultPatientAccessPolicy: legacyPolicy,
        setting: [{ name: 'openPatientRegistration', valueBoolean: true }],
      });
    });

    const res1 = await request(app)
      .post('/auth/newuser')
      .type('json')
      .send({
        projectId: project.id,
        firstName: 'Peggy',
        lastName: 'Patient',
        email: `peggy${randomUUID()}@example.com`,
        password: 'password!@#',
        recaptchaToken: 'xyz',
      });
    expect(res1).toHaveStatus(200);

    const res2 = await request(app).post('/auth/newpatient').type('json').send({
      login: res1.body.login,
      projectId: project.id,
    });
    expect(res2).toHaveStatus(200);

    const login = await getGlobalSystemRepo().readResource<Login>('Login', res1.body.login);
    const membershipRef = login.membership;
    if (!membershipRef) {
      throw new Error('Expected login membership');
    }
    const membership = await getGlobalSystemRepo().readReference(membershipRef);
    expect(membership.accessPolicy?.reference).toBe(legacyPolicy?.reference);
  });

  test('Requires default patient access policy in the project', async () => {
    const register = (projectName: string): ReturnType<typeof registerNew> =>
      withTestContext(() =>
        registerNew({
          firstName: 'Owner',
          lastName: 'Owner',
          projectName,
          email: `owner${randomUUID()}@example.com`,
          password: 'password!@#',
        })
      );
    const { project } = await register('Project A');
    const { project: otherProject } = await register('Project B');
    const systemRepo = getGlobalSystemRepo();

    await withTestContext(async () => {
      const otherPatient = await (
        await getProjectSystemRepo(otherProject)
      ).createResource<Patient>({
        resourceType: 'Patient',
        name: [{ given: ['Other'], family: 'Patient' }],
      });
      await systemRepo.updateResource({
        ...project,
        defaultAccessPolicies: project.defaultAccessPolicies?.filter((p) => p.profileType !== 'Patient'),
        defaultPatientAccessPolicy: { reference: `Patient/${otherPatient.id}` },
        setting: [{ name: 'openPatientRegistration', valueBoolean: true }],
      });
    });

    const res1 = await request(app)
      .post('/auth/newuser')
      .type('json')
      .send({
        projectId: project.id,
        firstName: 'Peggy',
        lastName: 'Patient',
        email: `peggy${randomUUID()}@example.com`,
        password: 'password!@#',
        recaptchaToken: 'xyz',
      });
    expect(res1).toHaveStatus(200);

    const res2 = await request(app).post('/auth/newpatient').type('json').send({
      login: res1.body.login,
      projectId: project.id,
    });
    expect(res2).toHaveStatus(404);

    const memberships = await systemRepo.searchResources<ProjectMembership>({
      resourceType: 'ProjectMembership',
      filters: [
        { code: 'project', operator: Operator.EQUALS, value: `Project/${project.id}` },
        { code: 'profile-type', operator: Operator.EQUALS, value: 'Patient' },
      ],
    });
    expect(memberships).toHaveLength(0);
  });

  test('Fails when open registration is not enabled', async () => {
    // Register as Christina
    const res1 = await request(app)
      .post('/auth/newuser')
      .type('json')
      .send({
        firstName: 'Christina',
        lastName: 'Smith',
        email: `christina${randomUUID()}@example.com`,
        password: 'password!@#',
        recaptchaToken: 'xyz',
        codeChallenge: 'xyz',
        codeChallengeMethod: 'plain',
      });
    expect(res1).toHaveStatus(200);

    const res2 = await request(app).post('/auth/newproject').type('json').send({
      login: res1.body.login,
      projectName: 'Christina Project',
    });
    expect(res2).toHaveStatus(200);

    const res3 = await request(app).post('/oauth2/token').type('form').send({
      grant_type: 'authorization_code',
      code: res2.body.code,
      code_verifier: 'xyz',
    });
    expect(res3).toHaveStatus(200);

    const projectId = resolveId(res3.body.project) as string;

    // New projects have a Patient default access policy, but openPatientRegistration is off
    const res4 = await request(app)
      .post('/auth/newuser')
      .type('json')
      .send({
        projectId,
        firstName: 'Peggy',
        lastName: 'Patient',
        email: `peggy${randomUUID()}@example.com`,
        password: 'password!@#',
        recaptchaToken: 'xyz',
        codeChallenge: 'xyz',
        codeChallengeMethod: 'plain',
      });
    expect(res4).toHaveStatus(400);
    expect(res4.body).toMatchObject(badRequest('Project does not allow open registration'));
  });

  test('Afiax: no open registration in a project with selfRegistration false (ADR-025)', async () => {
    const systemRepo = getGlobalSystemRepo();
    const owner = await request(app)
      .post('/auth/newuser')
      .type('json')
      .send({
        firstName: 'Owner',
        lastName: 'Closed',
        email: `owner${randomUUID()}@example.com`,
        password: 'password!@#',
        recaptchaToken: 'xyz',
        codeChallenge: 'xyz',
        codeChallengeMethod: 'plain',
      });
    expect(owner.status).toBe(200);
    const proj = await request(app)
      .post('/auth/newproject')
      .type('json')
      .send({ login: owner.body.login, projectName: 'My Afiax test' });
    const tokens = await request(app)
      .post('/oauth2/token')
      .type('form')
      .send({ grant_type: 'authorization_code', code: proj.body.code, code_verifier: 'xyz' });
    const projectId = resolveId(tokens.body.project) as string;
    const policy = await request(app)
      .post('/fhir/R4/AccessPolicy')
      .set('Authorization', 'Bearer ' + tokens.body.access_token)
      .type('json')
      .send({
        resourceType: 'AccessPolicy',
        name: 'Home record',
        resource: [{ resourceType: 'Patient', criteria: 'Patient?_id=%patient.id' }],
      });
    expect(policy.status).toBe(201);
    await withTestContext(() =>
      systemRepo.patchResource('Project', projectId, [
        { op: 'add', path: '/defaultPatientAccessPolicy', value: createReference(policy.body) },
        { op: 'add', path: '/setting', value: [{ name: 'openPatientRegistration', valueBoolean: true }] },
      ])
    );

    // Open: a patient user can be made (the login is kept for the next step)
    const early = await request(app)
      .post('/auth/newuser')
      .type('json')
      .send({
        projectId,
        firstName: 'Early',
        lastName: 'Patient',
        email: `early${randomUUID()}@example.com`,
        password: 'password!@#',
        recaptchaToken: 'xyz',
        codeChallenge: 'xyz',
        codeChallengeMethod: 'plain',
      });
    expect(early.status).toBe(200);

    // Close self-registration
    await withTestContext(() =>
      systemRepo.patchResource('Project', projectId, [
        { op: 'add', path: '/setting', value: [
            { name: 'openPatientRegistration', valueBoolean: true },
            { name: 'selfRegistration', valueBoolean: false },
          ],
        },
      ])
    );

    // newuser is refused, and no user is made
    const email = `late${randomUUID()}@example.com`;
    const late = await request(app).post('/auth/newuser').type('json').send({
      projectId,
      firstName: 'Late',
      lastName: 'Patient',
      email,
      password: 'password!@#',
      recaptchaToken: 'xyz',
      codeChallenge: 'xyz',
      codeChallengeMethod: 'plain',
    });
    expect(late.status).toBe(400);
    expect(late.body.issue[0].details.text).toBe('Sign up in the My Afiax app');
    const users = await withTestContext(() =>
      systemRepo.searchResources({
        resourceType: 'User',
        filters: [{ code: 'email', operator: Operator.EXACT, value: email }],
      })
    );
    expect(users).toHaveLength(0);

    // newpatient is refused too, even for a login made while it was open
    const res = await request(app).post('/auth/newpatient').type('json').send({ login: early.body.login, projectId });
    expect(res.status).toBe(400);
    expect(res.body.issue[0].details.text).toBe('Sign up in the My Afiax app');

    // Invites (what afiax-services uses after the SMS check) still work
    const invite = await request(app)
      .post(`/admin/projects/${projectId}/invite`)
      .set('Authorization', 'Bearer ' + tokens.body.access_token)
      .type('json')
      .send({
        resourceType: 'Patient',
        firstName: 'Invited',
        lastName: 'Patient',
        email: `invited${randomUUID()}@example.com`,
        password: 'password!@#',
        sendEmail: false,
      });
    expect(invite.status).toBe(200);
  });
});
