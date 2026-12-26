// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
import type { BotExecutionContext, BotExecutionResult } from '../../bots/types';
import { executeHttpBot } from '../external/execute';
import { getKnativeAuthHeaders, getKnativeConfig, getKnativeFunctionUrl } from './utils';

/**
 * Executes a Bot with Knative.
 * @param request - The bot execution context.
 * @returns The bot execution result.
 */
export function executeKnativeBot(request: BotExecutionContext): Promise<BotExecutionResult> {
  const config = getKnativeConfig();
  return executeHttpBot(getKnativeFunctionUrl(request.bot.id), request, {
    headers: getKnativeAuthHeaders(),
    timeoutMilliseconds: config.timeoutMilliseconds,
  });
}
