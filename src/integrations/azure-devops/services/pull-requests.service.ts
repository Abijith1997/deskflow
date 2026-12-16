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

  const createdSorted = createdLists.flat().sort(sortNewest);
  const createdWithAlerts = await enrichRaisedPrAlerts(createdSorted, pat);

  return {
    createdByMe: createdWithAlerts,
    needsMyReview: reviewLists.flat().sort(sortNewest),
  };
}

interface PrThread {
  status?: string;
  comments?: Array<{ commentType?: string }>;
}

interface PrStatus {
  state?: string;
  context?: { name?: string };
}

interface PolicyEvaluation {
  status?: string;
  configuration?: { type?: { displayName?: string } };
}

async function enrichRaisedPrAlerts(
  prs: ProjectPullRequest[],
  pat?: string,
): Promise<ProjectPullRequest[]> {
  return Promise.all(
    prs.slice(0, 15).map(async (pr) => {
      const repoId = pr.repository?.id;
      const projectId = pr.repository?.project?.id;
      if (!repoId) return pr;

      const [threadsRes, statusesRes, policyRes] = await Promise.allSettled([
        azureRequest<AzureListResponse<PrThread>>(
          `/git/repositories/${repoId}/pullRequests/${pr.pullRequestId}/threads`,
          { pat, config: { project: pr.projectName } },
        ),
        azureRequest<AzureListResponse<PrStatus>>(
          `/git/repositories/${repoId}/pullRequests/${pr.pullRequestId}/statuses`,
          { pat, config: { project: pr.projectName } },
        ),
        projectId
          ? azureRequest<AzureListResponse<PolicyEvaluation>>(
              `/policy/evaluations?artifactId=${encodeURIComponent(
                `vstfs:///CodeReview/CodeReviewId/${projectId}/${pr.pullRequestId}`,
              )}&api-version=7.1-preview.1`,
              { pat, config: { project: pr.projectName } },
            )
          : Promise.resolve({ count: 0, value: [] as PolicyEvaluation[] }),
      ]);

      const failingLabels: string[] = [];

      if (statusesRes.status === 'fulfilled') {
        for (const s of statusesRes.value.value) {
          if (s.state === 'failed' || s.state === 'error') {
            failingLabels.push(s.context?.name ?? 'Pipeline failed');
          }
        }
      }

      if (policyRes.status === 'fulfilled') {
        for (const p of policyRes.value.value) {
          if (p.status === 'rejected' || p.status === 'broken') {
            failingLabels.push(
              `${p.configuration?.type?.displayName ?? 'Build'} failed`,
            );
          }
        }
      }

      let activeCommentCount = 0;
      if (threadsRes.status === 'fulfilled') {
        activeCommentCount = threadsRes.value.value.filter(
          (t) =>
            t.status === 'active' &&
            (t.comments ?? []).some((c) => c.commentType === 'text'),
        ).length;
      }

      return {
        ...pr,
        alert: {
          hasFailingBuild: failingLabels.length > 0,
          failingLabels: Array.from(new Set(failingLabels)),
          activeCommentCount,
        },
      };
    }),
  ).then((enriched) => [...enriched, ...prs.slice(15)]);
}
