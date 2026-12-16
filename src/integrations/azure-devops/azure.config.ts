import type { AzureDevOpsConfig } from './azure.types';

const defaultProject = import.meta.env.VITE_AZURE_DEVOPS_PROJECT ?? '3X';
const configuredProjects = (import.meta.env.VITE_AZURE_DEVOPS_PROJECTS ?? '')
  .split(',')
  .map((item: string) => item.trim())
  .filter(Boolean);

export const DEFAULT_INCLUDED_REPOS = [
  'typescript-lambdas',
  '3X',
  'command-center-old',
] as const;

export const DAILY_QUERY_IDS = {
  hypercareBugs: '8b090e8a-e505-4c08-b05a-341d10a9381d',
  integrationBugs: '5d458285-4f88-4993-b2da-6136b0cb0545',
} as const;

export const AZURE_DEVOPS_CONFIG: AzureDevOpsConfig = {
  organization: import.meta.env.VITE_AZURE_DEVOPS_ORG ?? 'Aptia-Group-US',
  project: defaultProject,
  projects: configuredProjects.length > 0 ? configuredProjects : [defaultProject],
  team: import.meta.env.VITE_AZURE_DEVOPS_TEAM ?? 'I2',
  apiVersion: '7.1',
  baseUrl: 'https://dev.azure.com',
};

export function buildAzureProjectUrl(
  path: string,
  overrides?: Partial<AzureDevOpsConfig>,
): string {
  const config = { ...AZURE_DEVOPS_CONFIG, ...overrides };
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const separator = normalizedPath.includes('?') ? '&' : '?';
  const hasApiVersion = normalizedPath.includes('api-version=');

  return `${config.baseUrl}/${config.organization}/${encodeURIComponent(config.project)}/_apis${normalizedPath}${
    hasApiVersion ? '' : `${separator}api-version=${config.apiVersion}`
  }`;
}

export function buildAzureTeamUrl(
  path: string,
  overrides?: Partial<AzureDevOpsConfig>,
): string {
  const config = { ...AZURE_DEVOPS_CONFIG, ...overrides };
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const separator = normalizedPath.includes('?') ? '&' : '?';
  const hasApiVersion = normalizedPath.includes('api-version=');

  return `${config.baseUrl}/${config.organization}/${encodeURIComponent(config.project)}/${encodeURIComponent(config.team)}/_apis${normalizedPath}${
    hasApiVersion ? '' : `${separator}api-version=${config.apiVersion}`
  }`;
}

export function buildAzureOrgUrl(
  path: string,
  overrides?: Partial<AzureDevOpsConfig>,
): string {
  const config = { ...AZURE_DEVOPS_CONFIG, ...overrides };
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const separator = normalizedPath.includes('?') ? '&' : '?';
  const hasApiVersion = normalizedPath.includes('api-version=');

  return `${config.baseUrl}/${config.organization}/_apis${normalizedPath}${
    hasApiVersion ? '' : `${separator}api-version=${config.apiVersion}`
  }`;
}
