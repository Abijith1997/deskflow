import { createAzureAuthHeader } from './azure.auth';
import {
  buildAzureOrgUrl,
  buildAzureProjectUrl,
  buildAzureTeamUrl,
} from './azure.config';
import type { AzureDevOpsConfig } from './azure.types';

export interface AzureRequestOptions extends RequestInit {
  pat?: string;
  config?: Partial<AzureDevOpsConfig>;
}

async function executeAzureFetch<T>(
  url: string,
  options: AzureRequestOptions = {},
): Promise<T> {
  const { pat, headers, ...init } = options;

  const response = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: createAzureAuthHeader(pat),
      ...headers,
    },
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(
      `Azure DevOps API error (${response.status} ${response.statusText}): ${errorText || url}`,
    );
  }

  return (await response.json()) as T;
}

export async function azureRequest<T>(
  path: string,
  options: AzureRequestOptions = {},
): Promise<T> {
  return executeAzureFetch<T>(buildAzureProjectUrl(path, options.config), options);
}

export async function azureTeamRequest<T>(
  path: string,
  options: AzureRequestOptions = {},
): Promise<T> {
  return executeAzureFetch<T>(buildAzureTeamUrl(path, options.config), options);
}

export async function azureOrgRequest<T>(
  path: string,
  options: AzureRequestOptions = {},
): Promise<T> {
  return executeAzureFetch<T>(buildAzureOrgUrl(path, options.config), options);
}
