const PAT_STORAGE_KEY = 'deskflow.azure_devops_pat';

export function getAzurePat(): string | undefined {
  if (typeof window !== 'undefined') {
    const stored = window.localStorage.getItem(PAT_STORAGE_KEY)?.trim();
    if (stored) {
      return stored;
    }
  }

  const envPat = import.meta.env.VITE_AZURE_DEVOPS_PAT?.trim();
  return envPat || undefined;
}

export function hasAzurePat(): boolean {
  return Boolean(getAzurePat());
}

export function setAzurePat(pat: string): void {
  if (typeof window === 'undefined') return;
  const trimmed = pat.trim();
  if (trimmed) {
    window.localStorage.setItem(PAT_STORAGE_KEY, trimmed);
  } else {
    window.localStorage.removeItem(PAT_STORAGE_KEY);
  }
}

export function clearAzurePat(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(PAT_STORAGE_KEY);
}

export function createAzureAuthHeader(pat?: string): string {
  const token = pat ?? getAzurePat();
  if (!token) {
    throw new Error('Azure DevOps PAT is not configured.');
  }

  return `Basic ${btoa(`:${token}`)}`;
}
