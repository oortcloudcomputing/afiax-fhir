// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
import { badRequest, OperationOutcomeError } from '@medplum/core';
import type { LookupAddress, LookupOptions } from 'dns';
import { lookup } from 'dns';
import { Agent } from 'https';
import { BlockList, isIP } from 'net';
import type { RequestInit } from 'node-fetch';

/*
 * Requests to addresses that a customer chose: the base URL of their own HIE, SHA or KHIS connection, a
 * subscription endpoint, or a file to download. Without these checks, they could point the server at
 * Afiax's internal network.
 *
 * The IP address is checked at connection time, on the address the socket will use, so a name that
 * resolves to a public address once and to a private one the next time is refused as well.
 */

const blockedV4 = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blockedV4.addSubnet(network, prefix, 'ipv4');
}

// Global unicast is 2000::/3. Everything else is refused, including IPv4-mapped and NAT64 addresses.
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');

const blockedV6 = new BlockList();
for (const [network, prefix] of [
  ['2001::', 23], // Protocol assignments, including Teredo
  ['2001:db8::', 32], // Documentation
  ['2002::', 16], // 6to4, which embeds an IPv4 address
  ['3fff::', 20], // Documentation
] as const) {
  blockedV6.addSubnet(network, prefix, 'ipv6');
}

/**
 * Returns true if an IP address is on the public internet.
 * @param address - The IPv4 or IPv6 address.
 * @returns False for private, loopback, link-local and reserved addresses, and for anything that is not an IP address.
 */
export function isPublicIpAddress(address: string): boolean {
  switch (isIP(address)) {
    case 4:
      return !blockedV4.check(address, 'ipv4');
    case 6:
      return globalV6.check(address, 'ipv6') && !blockedV6.check(address, 'ipv6');
    default:
      return false;
  }
}

function notAllowed(reason: string): OperationOutcomeError {
  return new OperationOutcomeError(badRequest(`Connection address not allowed: ${reason}`));
}

/**
 * Checks the parts of a customer's URL that can be checked without DNS.
 * @param value - The URL.
 * @throws If the URL is not https, has a user name or password, or names a non-public IP address.
 */
export function assertCustomerUrl(value: string): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw notAllowed('it is not a valid URL');
  }
  if (url.protocol !== 'https:') {
    throw notAllowed('it must start with https://');
  }
  if (url.username || url.password) {
    throw notAllowed('it must not contain a user name or password');
  }
  // Node does not call `lookup` for IP addresses, so they are checked here. URL has already turned
  // forms such as 0x7f.1 and 2130706433 into 127.0.0.1.
  const host = url.hostname.replace('[', '').replace(']', '');
  if (isIP(host) && !isPublicIpAddress(host)) {
    throw notAllowed('it must be on the public internet');
  }
}

type LookupCallback = (err: Error | null, address?: string | LookupAddress[], family?: number) => void;

/**
 * DNS lookup that fails unless every address of the host is public.
 * @param hostname - The host name.
 * @param options - The lookup options from the socket.
 * @param callback - Called with the addresses, in the form the socket asked for.
 */
export function publicLookup(hostname: string, options: LookupOptions, callback: LookupCallback): void {
  lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) {
      callback(err);
    } else if (addresses.length === 0 || !addresses.every((entry) => isPublicIpAddress(entry.address))) {
      callback(notAllowed('it must be on the public internet'));
    } else if (options.all) {
      callback(null, addresses);
    } else {
      callback(null, addresses[0].address, addresses[0].family);
    }
  });
}

// No keep-alive: every request makes a new connection, so every request is checked.
const customerAgent = new Agent({ keepAlive: false, lookup: publicLookup as Agent['options']['lookup'] });

/** A connection whose address either Afiax or a customer chose. */
export interface OutboundConnection {
  readonly baseUrl: string;
  /** True only when Afiax chose the address (system secrets or a built-in URL). Such an address may be internal. */
  readonly afiaxAddress?: boolean;
}

/**
 * Returns the extra fetch options for a request to a connection's base URL.
 * Without `afiaxAddress`, the address is treated as chosen by a customer: it must be public https, and
 * redirects are refused because they could lead back inside.
 * @param connection - The connection.
 * @returns The options to add to the fetch call.
 * @throws If a customer's address is not allowed.
 */
export function outboundOptions(connection: OutboundConnection): Pick<RequestInit, 'agent' | 'redirect'> {
  if (connection.afiaxAddress) {
    return {};
  }
  return customerUrlOptions(connection.baseUrl);
}

/**
 * Returns the extra fetch options for a request to a customer's URL. Redirects are refused.
 * @param url - The URL.
 * @returns The options to add to the fetch call.
 * @throws If the address is not allowed.
 */
export function customerUrlOptions(url: string): Pick<RequestInit, 'agent' | 'redirect'> {
  assertCustomerUrl(url);
  return { agent: customerAgent, redirect: 'error' };
}

/**
 * Returns the extra fetch options for a download from a customer's URL. File hosts often redirect,
 * so redirects are followed, and every address on the way is checked.
 * @param url - The URL.
 * @returns The options to add to the fetch call.
 * @throws If the address is not allowed.
 */
export function customerDownloadOptions(url: string): Pick<RequestInit, 'agent'> {
  assertCustomerUrl(url);
  return {
    // node-fetch calls this for the first request and again for each redirect
    agent: (hop) => {
      assertCustomerUrl(hop.href);
      return customerAgent;
    },
  };
}

/**
 * Returns the extra fetch options for a rest-hook subscription.
 * @param url - The subscription endpoint.
 * @param internalUrls - Afiax's own internal endpoints, from the `internalSubscriptionUrls` setting.
 * @returns The options to add to the fetch call.
 * @throws If the address is neither public nor one of Afiax's own.
 */
export function subscriptionOptions(
  url: string,
  internalUrls: string | undefined
): Pick<RequestInit, 'agent' | 'redirect'> {
  return isInternalSubscriptionUrl(url, internalUrls) ? { redirect: 'error' } : customerUrlOptions(url);
}

function isInternalSubscriptionUrl(value: string, internalUrls: string | undefined): boolean {
  if (!internalUrls || !URL.canParse(value)) {
    return false;
  }
  const url = new URL(value);
  return internalUrls.split(',').some((entry) => {
    const allowed = entry.trim();
    if (!URL.canParse(allowed)) {
      return false;
    }
    const { origin, pathname } = new URL(allowed);
    // Compared as parsed URLs, so ".." and look-alike host names do not match
    return (
      url.origin === origin &&
      !url.username &&
      !url.password &&
      url.pathname.startsWith(pathname.endsWith('/') ? pathname : pathname + '/')
    );
  });
}

/**
 * Removes slashes from the end of a URL. A loop, because /\/+$/ is slow on a long run of slashes.
 * @param url - The URL.
 * @returns The URL without trailing slashes.
 */
export function trimTrailingSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url[end - 1] === '/') {
    end--;
  }
  return url.slice(0, end);
}
