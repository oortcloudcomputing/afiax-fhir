// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { badRequest } from '@medplum/core';
import { randomUUID } from 'crypto';
import express from 'express';
import { pwnedPassword } from 'hibp';
import fetch from 'node-fetch';
import request from 'supertest';
import { initApp, shutdownApp } from '../app';
import { loadTestConfig } from '../config/loader';
import { initTestAuth, setupPwnedPasswordMock, setupRecaptchaMock, withTestContext } from '../test.setup';
import { registerNew } from './register';

jest.mock('hibp');
jest.mock('node-fetch');

const app = express();

describe('Change Password', () => {
  beforeAll(async () => {
    const config = await loadTestConfig();
    await initApp(app, config);
  });

  afterAll(async () => {
    await shutdownApp();
  });

  beforeEach(() => {
    (fetch as unknown as jest.Mock).mockClear();
    (pwnedPassword as unknown as jest.Mock).mockClear();
    setupPwnedPasswordMock(pwnedPassword as unknown as jest.Mock, 0);
    setupRecaptchaMock(fetch as unknown as jest.Mock, true);
  });

  test('Success', async () => {
    const { accessToken } = await withTestContext(() =>
      registerNew({
        firstName: 'John',
        lastName: 'Adams',
        projectName: 'Adams Project',
        email: `john${randomUUID()}@example.com`,
        password: 'password!@#',
      })
    );

    const res2 = await request(app)
      .post('/auth/changepassword')
      .set('Authorization', 'Bearer ' + accessToken)
      .send({
        oldPassword: 'password!@#',
        newPassword: 'password!@#123',
      });

    expect(res2.status).toBe(200);
  });

  test('Signs out other sessions and keeps this one', async () => {
    const email = `abigail${randomUUID()}@example.com`;
    const password = 'password!@#';
    const { accessToken } = await withTestContext(() =>
      registerNew({ firstName: 'Abigail', lastName: 'Adams', projectName: 'Abigail Project', email, password })
    );

    const login = await request(app)
      .post('/auth/login')
      .type('json')
      .send({ email, password, scope: 'openid offline', codeChallenge: 'xyz', codeChallengeMethod: 'plain' });
    const other = await request(app)
      .post('/oauth2/token')
      .type('form')
      .send({ grant_type: 'authorization_code', code: login.body.code, code_verifier: 'xyz' });
    expect(other.status).toBe(200);

    const status = async (token: string): Promise<number> =>
      (
        await request(app)
          .get('/auth/me')
          .set('Authorization', 'Bearer ' + token)
      ).status;
    expect(await status(other.body.access_token)).toBe(200);

    const res = await request(app)
      .post('/auth/changepassword')
      .set('Authorization', 'Bearer ' + accessToken)
      .send({ oldPassword: password, newPassword: 'password!@#123' });
    expect(res.status).toBe(200);

    expect(await status(accessToken)).toBe(200);
    expect(await status(other.body.access_token)).toBe(401);
    const refresh = await request(app)
      .post('/oauth2/token')
      .type('form')
      .send({ grant_type: 'refresh_token', refresh_token: other.body.refresh_token });
    expect(refresh.status).toBe(400);
  });

  test('Only an access token gives access', async () => {
    const email = `martha${randomUUID()}@example.com`;
    const password = 'password!@#';
    await withTestContext(() =>
      registerNew({ firstName: 'Martha', lastName: 'Adams', projectName: 'Martha Project', email, password })
    );
    const login = await request(app)
      .post('/auth/login')
      .type('json')
      .send({ email, password, scope: 'openid offline', codeChallenge: 'xyz', codeChallengeMethod: 'plain' });
    const tokens = await request(app)
      .post('/oauth2/token')
      .type('form')
      .send({ grant_type: 'authorization_code', code: login.body.code, code_verifier: 'xyz' });
    for (const [name, status] of [
      ['access_token', 200],
      ['id_token', 401],
      ['refresh_token', 401],
    ] as const) {
      expect(tokens.body[name]).toBeDefined();
      const res = await request(app)
        .get('/fhir/R4/Patient')
        .set('Authorization', 'Bearer ' + tokens.body[name]);
      expect([name, res.status]).toEqual([name, status]);
    }
  });

  test('Missing old password', async () => {
    const { accessToken } = await withTestContext(() =>
      registerNew({
        firstName: 'Thomas',
        lastName: 'Jefferson',
        projectName: 'Jefferson Project',
        email: `thomas${randomUUID()}@example.com`,
        password: 'password!@#',
      })
    );

    const res2 = await request(app)
      .post('/auth/changepassword')
      .set('Authorization', 'Bearer ' + accessToken)
      .send({
        oldPassword: '',
        newPassword: 'password!@#123',
      });

    expect(res2.status).toBe(400);
  });

  test('Old password not set', async () => {
    // This creates a ClientApplication user
    const accessToken = await initTestAuth();

    const res2 = await request(app)
      .post('/auth/changepassword')
      .set('Authorization', 'Bearer ' + accessToken)
      .send({
        oldPassword: 'foobarbang',
        newPassword: 'password!@#123',
      });

    expect(res2.status).toBe(400);
    expect(res2.body).toMatchObject(badRequest('Existing password not set', 'oldPassword'));
  });

  test('Incorrect old password', async () => {
    const { accessToken } = await withTestContext(() =>
      registerNew({
        firstName: 'Thomas',
        lastName: 'Jefferson',
        projectName: 'Jefferson Project',
        email: `thomas${randomUUID()}@example.com`,
        password: 'password!@#',
      })
    );

    const res2 = await request(app)
      .post('/auth/changepassword')
      .set('Authorization', 'Bearer ' + accessToken)
      .send({
        oldPassword: 'foobarbang',
        newPassword: 'password!@#123',
      });

    expect(res2.status).toBe(400);
    expect(res2.body).toMatchObject(badRequest('Incorrect password', 'oldPassword'));
  });

  test('Breached password', async () => {
    const { accessToken } = await withTestContext(() =>
      registerNew({
        firstName: 'Thomas',
        lastName: 'Jefferson',
        projectName: 'Jefferson Project',
        email: `thomas${randomUUID()}@example.com`,
        password: 'password!@#',
      })
    );

    // Mock the pwnedPassword function to return "1", meaning the password is breached.
    setupPwnedPasswordMock(pwnedPassword as unknown as jest.Mock, 1);

    const res2 = await request(app)
      .post('/auth/changepassword')
      .set('Authorization', 'Bearer ' + accessToken)
      .send({
        oldPassword: 'password!@#',
        newPassword: 'breached',
      });

    expect(res2.status).toBe(400);
    expect(res2.body).toMatchObject(badRequest('Password found in breach database', 'newPassword'));
  });
});
