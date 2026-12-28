// SPDX-FileCopyrightText: Copyright Orangebot, Inc. and Medplum contributors
// SPDX-License-Identifier: Apache-2.0
import { concatUrls, createReference, Hl7Message, normalizeErrorString } from '@medplum/core';
import fetch from 'node-fetch';
import type { BotExecutionContext, BotExecutionResult } from '../../bots/types';
import { getConfig } from '../../config/loader';
import { buildTraceparent } from '../../util/tracing';

export interface ExternalBotPayload extends Record<string, unknown> {
  readonly bot: ReturnType<typeof createReference>;
  readonly baseUrl: string;
  readonly requester: BotExecutionContext['requester'];
  readonly accessToken: string;
  readonly project: BotExecutionContext['project'];
  readonly input: unknown;
  readonly contentType: string;
  readonly secrets: BotExecutionContext['secrets'];
  readonly traceId: string | undefined;
  readonly traceparent: string | undefined;
  readonly headers: BotExecutionContext['headers'];
}

export interface ExternalBotRequestOptions {
  readonly headers?: Record<string, string>;
  readonly timeoutMilliseconds?: number;
}

/**
 * Builds the shared execution payload used by external bot runtimes.
 * @param request - The bot execution context.
 * @returns The JSON payload sent to the external runtime.
 */
export function buildBotExecutionPayload(request: BotExecutionContext): ExternalBotPayload {
  const { bot, accessToken, project, requester, secrets, input, contentType, traceId, headers } = request;
  return {
    bot: createReference(bot),
    baseUrl: getConfig().baseUrl,
    requester,
    accessToken,
    project,
    input: input instanceof Hl7Message ? input.toString() : input,
    contentType,
    secrets,
    traceId,
    traceparent: buildTraceparent(traceId),
    headers,
  };
}

/**
 * Resolves an external runtime URL. If the template includes "{{id}}", then
 * the bot ID is substituted directly. Otherwise, a default path segment is appended.
 * @param templateOrBaseUrl - A URL template containing "{{id}}", or a base URL.
 * @param botId - The bot ID.
 * @param defaultPathPrefix - Path prefix used before the bot ID when the URL has no "{{id}}".
 * @returns The resolved runtime URL.
 */
export function resolveBotRuntimeUrl(templateOrBaseUrl: string, botId: string, defaultPathPrefix = 'bot-'): string {
  if (templateOrBaseUrl.includes('{{id}}')) {
    return templateOrBaseUrl.replaceAll('{{id}}', botId);
  }
  return concatUrls(templateOrBaseUrl, `${defaultPathPrefix}${botId}`);
}

type BotResponse = { success?: boolean; logResult?: string; returnValue?: any };

function parseBotResponse(body: string): BotResponse | undefined {
  if (!body) {
    return undefined;
  }
  try {
    return JSON.parse(body);
  } catch (err) {
    throw new Error(`Invalid response from bot: ${body.substring(0, 200)}`, { cause: err });
  }
}

/**
 * Executes a bot against an HTTP-based external runtime.
 * @param url - The runtime URL to POST to.
 * @param request - The bot execution context.
 * @param options - Optional extra headers and timeout.
 * @returns The bot execution result.
 */
export async function executeHttpBot(
  url: string,
  request: BotExecutionContext,
  options?: ExternalBotRequestOptions
): Promise<BotExecutionResult> {
  const controller = options?.timeoutMilliseconds ? new AbortController() : undefined;
  const timeout =
    controller && options?.timeoutMilliseconds
      ? setTimeout(() => controller.abort(), options.timeoutMilliseconds)
      : undefined;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...options?.headers,
      },
      body: JSON.stringify(buildBotExecutionPayload(request)),
      signal: controller?.signal,
    });

    const responseBody = await response.text();
    const parsedResponse = parseBotResponse(responseBody);
    if (!response.ok && parsedResponse?.logResult === undefined && parsedResponse?.returnValue === undefined) {
      throw new Error(`HTTP error! Status: ${response.status}, Message: ${responseBody}`);
    }

    // A bot that failed reports its own log and return value
    return {
      success: response.ok && parsedResponse?.success !== false,
      logResult: parsedResponse?.logResult ?? '',
      returnValue: parsedResponse?.returnValue,
    };
  } catch (err) {
    return {
      success: false,
      logResult: normalizeErrorString(err),
    };
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
  }
}
