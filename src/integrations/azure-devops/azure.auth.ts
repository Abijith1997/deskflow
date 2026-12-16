export function getAzurePat(): string | undefined {
  return import.meta.env.VITE_AZURE_DEVOPS_PAT;
}

export function createAzureAuthHeader(pat?: string): string {
  const token = pat ?? getAzurePat();
  if (!token) {
    throw new Error('Azure DevOps PAT is not configured.');
  }

  return `Basic ${btoa(`:${token}`)}`;
}
