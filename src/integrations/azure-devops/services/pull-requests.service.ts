import { azureOrgRequest, azureRequest } from '../azure.client';
import { AZURE_DEVOPS_CONFIG } from '../azure.config';
import type {
  AzureConnectionData,
  AzureListResponse,
  AzureProject,
  ProjectPullRequest,
  PullRequest,
  PullRequestStatus,
} from '../azure.types';

export interface MyPullRequestsResult {
  createdByMe: ProjectPullRequest[];
  needsMyReview: ProjectPullRequest[];
}

export async function getAccessibleProjects(pat?: string): Promise<AzureProject[]> {
  const response = await azureOrgRequest<AzureListResponse<AzureProject>>(
    '/projects',
    { pat },
  );

  return response.value;
}

export async function getCurrentAzureUser(
  pat?: string,
): Promise<AzureConnectionData['authenticatedUser']> {
  const response = await azureOrgRequest<AzureConnectionData>(
    '/connectionData?api-version=7.1-preview',
    { pat },
  );

  return response.authenticatedUser;
}

export async function getPullRequests(
  status: PullRequestStatus = 'active',
  project?: string,
  pat?: string,
): Promise<PullRequest[]> {
  const response = await azureRequest<AzureListResponse<PullRequest>>(
    `/git/pullrequests?searchCriteria.status=${status}`,
    {
      pat,
      config: project ? { project } : undefined,
    },
  );

  return response.value;
}

export async function getMyActivePullRequests(
  userId: string,
  projects: string[] = AZURE_DEVOPS_CONFIG.projects,
  pat?: string,
): Promise<MyPullRequestsResult> {
  const targetProjects = projects.length > 0 ? projects : [AZURE_DEVOPS_CONFIG.project];

  const [createdLists, reviewLists] = await Promise.all([
    Promise.all(
      targetProjects.map(async (projectName) => {
        const res = await azureRequest<AzureListResponse<PullRequest>>(
          `/git/pullrequests?searchCriteria.status=active&searchCriteria.creatorId=${encodeURIComponent(userId)}`,
          { pat, config: { project: projectName } },
        );
        return res.value.map(
          (pr): ProjectPullRequest => ({ ...pr, projectName }),
        );
      }),
    ),
    Promise.all(
      targetProjects.map(async (projectName) => {
        const res = await azureRequest<AzureListResponse<PullRequest>>(
          `/git/pullrequests?searchCriteria.status=active&searchCriteria.reviewerId=${encodeURIComponent(userId)}`,
          { pat, config: { project: projectName } },
        );
        return res.value.map(
          (pr): ProjectPullRequest => ({ ...pr, projectName }),
        );
      }),
    ),
  ]);

  const sortNewest = (a: ProjectPullRequest, b: ProjectPullRequest) =>
    new Date(b.creationDate).getTime() - new Date(a.creationDate).getTime();

  return {
    createdByMe: createdLists.flat().sort(sortNewest),
    needsMyReview: reviewLists.flat().sort(sortNewest),
  };
}
