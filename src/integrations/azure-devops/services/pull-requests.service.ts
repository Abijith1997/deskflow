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
  const reviewSorted = reviewLists.flat().sort(sortNewest);

  const [createdWithAlerts, reviewWithAlerts] = await Promise.all([
    enrichPrAlerts(createdSorted, pat),
    enrichPrAlerts(reviewSorted, pat),
  ]);

  return {
    createdByMe: createdWithAlerts,
    needsMyReview: reviewWithAlerts,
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
  evaluationId?: string;
  status?: string;
  configuration?: {
    isEnabled?: boolean;
    type?: { id?: string; displayName?: string };
  };
}

const BUILD_POLICY_TYPE_ID = '0609b952-1397-4640-95ec-e00a01b2c241';

function isBuildPolicy(p: PolicyEvaluation): boolean {
  return (
    p.configuration?.isEnabled !== false &&
    (p.configuration?.type?.id === BUILD_POLICY_TYPE_ID ||
      p.configuration?.type?.displayName === 'Build')
  );
}

async function fetchPrPolicyEvaluations(
  pr: ProjectPullRequest,
  pat?: string,
): Promise<PolicyEvaluation[]> {
  const projectId = pr.repository?.project?.id;
  if (!projectId) return [];

  const res = await azureRequest<AzureListResponse<PolicyEvaluation>>(
    `/policy/evaluations?artifactId=${encodeURIComponent(
      `vstfs:///CodeReview/CodeReviewId/${projectId}/${pr.pullRequestId}`,
    )}&api-version=7.1-preview.1`,
    { pat, config: { project: pr.projectName } },
  );

  return res.value;
}

export async function requeuePrBuild(
  pr: ProjectPullRequest,
  pat?: string,
): Promise<number> {
  let evaluationIds = pr.alert?.buildEvaluationIds ?? [];

  if (evaluationIds.length === 0) {
    const evaluations = await fetchPrPolicyEvaluations(pr, pat);
    evaluationIds = evaluations
      .filter(isBuildPolicy)
      .map((p) => p.evaluationId)
      .filter((id): id is string => Boolean(id));
  }

  if (evaluationIds.length === 0) {
    throw new Error(`No CI build policy found for PR #${pr.pullRequestId}`);
  }

  await Promise.all(
    evaluationIds.map((evaluationId) =>
      azureRequest(
        `/policy/evaluations/${evaluationId}?api-version=7.1-preview.1`,
        {
          method: 'PATCH',
          pat,
          config: { project: pr.projectName },
        },
      ),
    ),
  );

  return evaluationIds.length;
}

export async function requeueAllPrBuilds(
  prs: ProjectPullRequest[],
  pat?: string,
): Promise<{ requeuedPrs: number; failedPrs: number }> {
  const results = await Promise.allSettled(
    prs.map((pr) => requeuePrBuild(pr, pat)),
  );

  let requeuedPrs = 0;
  let failedPrs = 0;

  for (const res of results) {
    if (res.status === 'fulfilled') requeuedPrs += 1;
    else failedPrs += 1;
  }

  return { requeuedPrs, failedPrs };
}

async function enrichPrAlerts(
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
          ? fetchPrPolicyEvaluations(pr, pat)
          : Promise.resolve([] as PolicyEvaluation[]),
      ]);

      const failingLabels: string[] = [];
      const buildEvaluationIds: string[] = [];

      if (statusesRes.status === 'fulfilled') {
        for (const s of statusesRes.value.value) {
          if (s.state === 'failed' || s.state === 'error') {
            failingLabels.push(s.context?.name ?? 'Pipeline failed');
          }
        }
      }

      if (policyRes.status === 'fulfilled') {
        for (const p of policyRes.value) {
          if (isBuildPolicy(p) && p.evaluationId) {
            buildEvaluationIds.push(p.evaluationId);
          }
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
          buildEvaluationIds,
        },
      };
    }),
  ).then((enriched) => [...enriched, ...prs.slice(15)]);
}
