// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
import type { Project } from '@medplum/fhirtypes';
import type { LookupAddress } from 'dns';
import * as dns from 'dns';
import type { Server } from 'http';
import { createServer } from 'http';
import type { AddressInfo } from 'net';
import fetch from 'node-fetch';
import { clearKenyaHieTokenCache, getAfyaLinkToken, getKenyaAfyaLinkCredentials } from '../country-pack/kenya/afyalink';
import { getKhisConnection, pushKhisTrackerEvent } from '../country-pack/kenya/khis';
import { checkKenyaShaClaimStatus, getKenyaShaClaimsCredentials } from '../country-pack/kenya/sha';
import {
  assertCustomerUrl,
  customerDownloadOptions,
  isPublicIpAddress,
  outboundOptions,
  publicLookup,
  trimTrailingSlashes,
} from './outbound';

jest.mock('dns', () => {
  const actual = jest.requireActual('dns');
  return { ...actual, lookup: jest.fn(actual.lookup) };
});

const mockLookup = dns.lookup as unknown as jest.Mock;

function resolvesTo(...addresses: string[]): void {
  mockLookup.mockImplementationOnce((_host, _options, callback) =>
    callback(
      null,
      addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }))
    )
  );
}

describe('Outbound addresses', () => {
  test.each(['8.8.8.8', '41.90.0.1', '172.15.0.1', '172.32.0.1', '100.128.0.1', '2606:4700::1111', '2a00:1450::1'])(
    '%s is public',
    (address) => {
      expect(isPublicIpAddress(address)).toBe(true);
    }
  );

  test.each([
    '0.0.0.0',
    '10.43.0.1',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '198.18.0.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:8.8.8.8',
    '64:ff9b::a00:1',
    'fd00::1',
    'fe80::1',
    'ff02::1',
    '2001:db8::1',
    '2002:7f00:1::',
    'not-an-address',
  ])('%s is not public', (address) => {
    expect(isPublicIpAddress(address)).toBe(false);
  });

  test.each([
    'http://ilm-dev.dha.go.ke/api',
    'file:///etc/passwd',
    'https://user:pass@ilm-dev.dha.go.ke',
    'https://127.0.0.1',
    'https://0x7f.1',
    'https://2130706433',
    'https://169.254.169.254/latest/meta-data',
    'https://[::1]:8200',
    'https://[::ffff:10.0.0.1]',
    'not a url',
  ])('refuses %s', (url) => {
    expect(() => assertCustomerUrl(url)).toThrow('Connection address not allowed');
  });

  test.each(['https://ilm-dev.dha.go.ke/uat-middleware/api/v1', 'https://8.8.8.8:8443'])('accepts %s', (url) => {
    expect(() => assertCustomerUrl(url)).not.toThrow();
  });

  test('lookup refuses a name with any address that is not public', () => {
    const callback = jest.fn();
    resolvesTo('8.8.8.8', '10.0.0.1');
    publicLookup('mixed.example', { all: true }, callback);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback.mock.calls[0][0].message).toContain('public internet');
  });

  test('lookup returns the form the socket asked for', () => {
    const all = jest.fn();
    resolvesTo('8.8.8.8', '8.8.4.4');
    publicLookup('ok.example', { all: true }, all);
    expect((all.mock.calls[0][1] as LookupAddress[]).map((a) => a.address)).toEqual(['8.8.8.8', '8.8.4.4']);

    const one = jest.fn();
    resolvesTo('8.8.8.8');
    publicLookup('ok.example', {}, one);
    expect(one).toHaveBeenCalledWith(null, '8.8.8.8', 4);
  });

  test('lookup passes on DNS errors and refuses an empty answer', () => {
    const failed = jest.fn();
    mockLookup.mockImplementationOnce((_host, _options, callback) => callback(new Error('ENOTFOUND')));
    publicLookup('missing.example', {}, failed);
    expect(failed.mock.calls[0][0].message).toBe('ENOTFOUND');

    const empty = jest.fn();
    resolvesTo();
    publicLookup('empty.example', {}, empty);
    expect(empty.mock.calls[0][0].message).toContain('public internet');
  });

  test('limits every address except one Afiax chose', () => {
    expect(outboundOptions({ baseUrl: 'http://erp.internal', afiaxAddress: true })).toEqual({});
    expect(outboundOptions({ baseUrl: 'https://customer.example' })).toMatchObject({ redirect: 'error' });
    expect(() => outboundOptions({ baseUrl: 'http://customer.example' })).toThrow('https://');
  });

  test('trims trailing slashes, quickly', () => {
    expect(trimTrailingSlashes('https://a.example/v1///')).toBe('https://a.example/v1');
    expect(trimTrailingSlashes('///')).toBe('');
    const start = Date.now();
    trimTrailingSlashes('/'.repeat(200_000) + 'x');
    expect(Date.now() - start).toBeLessThan(500);
  });

  // Real requests to a real server on this machine, standing in for a system on Afiax's internal network.
  describe('internal server', () => {
    let server: Server;
    let port: number;
    let connections = 0;

    beforeAll(async () => {
      server = createServer((_req, res) => {
        res.statusCode = 500;
        res.end('internal-data');
      });
      server.on('connection', () => connections++);
      await new Promise<void>((resolve) => {
        server.listen(0, '127.0.0.1', resolve);
      });
      port = (server.address() as AddressInfo).port;
    });

    afterAll(async () => {
      await new Promise((resolve) => {
        server.close(resolve);
      });
    });

    beforeEach(() => {
      connections = 0;
      clearKenyaHieTokenCache();
    });

    function project(prefix: string, names: string[], baseUrl: string): Project {
      return {
        resourceType: 'Project',
        secret: [
          { name: `${prefix}BaseUrl`, valueString: baseUrl },
          ...names.map((name) => ({ name: prefix + name, valueString: 'mine' })),
        ],
      };
    }

    const connectors: [string, (baseUrl: string) => Promise<unknown>][] = [
      [
        'HIE',
        (url) => getAfyaLinkToken(getKenyaAfyaLinkCredentials(project('kenyaHie', ['ClientId', 'ClientSecret'], url))),
      ],
      [
        'SHA',
        (url) =>
          checkKenyaShaClaimStatus(
            getKenyaShaClaimsCredentials(project('kenyaShaClaims', ['AccessKey', 'SecretKey'], url)),
            'claim-1'
          ),
      ],
      [
        'KHIS',
        (url) =>
          pushKhisTrackerEvent(getKhisConnection(project('kenyaKhis', ['Username', 'Password'], url)), {
            program: 'p',
            orgUnit: 'o',
            occurredAt: '2026-12-26',
            status: 'COMPLETED',
            dataValues: [],
          }),
      ],
    ];

    test.each(connectors)('%s: a customer cannot reach it', async (_name, send) => {
      for (const baseUrl of [`http://127.0.0.1:${port}`, `https://127.0.0.1:${port}`, `https://localhost:${port}`]) {
        const error = await send(baseUrl).then(
          () => undefined,
          (err) => err as Error
        );
        expect(error?.message).toContain('Connection address not allowed');
        expect(error?.message).not.toContain('internal-data');
      }
      expect(connections).toBe(0);
    });

    test('a public name that resolves to it is refused before connecting', async () => {
      resolvesTo('127.0.0.1');
      const baseUrl = `https://rebind.example:${port}`;
      await expect(fetch(baseUrl, outboundOptions({ baseUrl }))).rejects.toThrow('Connection address not allowed');
      expect(connections).toBe(0);
    });

    test('a download is refused before connecting, also after a redirect', async () => {
      resolvesTo('127.0.0.1');
      const url = `https://files.example:${port}/x`;
      await expect(fetch(url, customerDownloadOptions(url))).rejects.toThrow('Connection address not allowed');

      const { agent } = customerDownloadOptions('https://files.example/x');
      const pick = agent as (hop: URL) => unknown;
      expect(pick(new URL('https://cdn.example/x'))).toBeDefined();
      expect(() => pick(new URL(`http://127.0.0.1:${port}/`))).toThrow('Connection address not allowed');
      expect(connections).toBe(0);
    });

    test('Afiax can still use an internal address of its own', async () => {
      const own: Project = {
        resourceType: 'Project',
        systemSecret: project('kenyaHie', ['ClientId', 'ClientSecret'], `http://127.0.0.1:${port}`).secret,
      };
      await expect(getAfyaLinkToken(getKenyaAfyaLinkCredentials(own))).rejects.toThrow('(500): internal-data');
      expect(connections).toBe(1);
    });
  });
});
