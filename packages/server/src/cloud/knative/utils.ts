// SPDX-FileCopyrightText: Copyright Oortcloud Computing Limited
// SPDX-License-Identifier: AGPL-3.0-only
import { getConfig } from '../../config/loader';
import type { MedplumKnativeConfig } from '../../config/types';
import { resolveBotRuntimeUrl } from '../external/execute';

/**
 * Returns the Knative configuration from the Medplum configuration.
 * Throws an error if Knative is not enabled in the configuration.
 * @returns The Knative configuration.
 */
export function getKnativeConfig(): MedplumKnativeConfig {
  const config = getConfig().knative;
  if (!config) {
    throw new Error('Knative bots are not enabled');
  }
  return config;
}

export function getKnativeFunctionUrl(id: string): string {
  const config = getKnativeConfig();
  return resolveBotRuntimeUrl(config.invocationUrl, id);
}

export function getKnativeAuthHeaders(): Record<string, string> | undefined {
  const { authHeader, authToken } = getKnativeConfig();
  if (!authHeader || !authToken) {
    return undefined;
  }
  return { [authHeader]: authToken };
}
