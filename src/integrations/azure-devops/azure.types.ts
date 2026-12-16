export interface AzureDevOpsConfig {
  organization: string;
  project: string;
  projects: string[];
  team: string;
  apiVersion: string;
  baseUrl: string;
}

export interface AzureListResponse<T> {
  count: number;
  value: T[];
}

export interface AzureIdentityRef {
  id: string;
  displayName: string;
  uniqueName?: string;
  imageUrl?: string;
}

export interface AzureProject {
  id: string;
  name: string;
  state: string;
  visibility: string;
  url: string;
}

export interface AzureConnectionData {
  authenticatedUser: {
    id: string;
    providerDisplayName: string;
    properties?: {
      Account?: {
        $value?: string;
      };
    };
  };
}

export interface WorkItem {
  id: number;
  rev: number;
  url: string;
  fields: Record<string, unknown>;
}

export interface WorkItemReference {
  id: number;
  url: string;
}

export interface WorkItemQueryResult {
  queryType: string;
  queryResultType: string;
  asOf: string;
  workItems?: WorkItemReference[];
}

export interface SavedQueryMetadata {
  id: string;
  name: string;
  path: string;
  queryType: string;
}

export interface SavedQueryData {
  id: string;
  name: string;
  items: WorkItem[];
}

export interface SprintIteration {
  id: string;
  name: string;
  path: string;
  attributes: {
    startDate?: string;
    finishDate?: string;
    timeFrame: 'past' | 'current' | 'future';
  };
  url: string;
}

export interface IterationWorkItemsResponse {
  workItemRelations: Array<{
    rel: string | null;
    source: { id: number } | null;
    target: { id: number };
  }>;
}

export type PullRequestStatus = 'active' | 'abandoned' | 'completed' | 'all';

export interface AzureRepositoryRef {
  id: string;
  name: string;
  project?: {
    id: string;
    name: string;
  };
}

export interface AzureReviewerRef extends AzureIdentityRef {
  vote: number;
  isRequired?: boolean;
}

export interface PullRequest {
  pullRequestId: number;
  title: string;
  description?: string;
  status: PullRequestStatus;
  isDraft?: boolean;
  creationDate: string;
  sourceRefName: string;
  targetRefName: string;
  createdBy: AzureIdentityRef;
  repository?: AzureRepositoryRef;
  reviewers?: AzureReviewerRef[];
  url: string;
}

export interface PullRequestAlertInfo {
  hasFailingBuild: boolean;
  failingLabels: string[];
  activeCommentCount: number;
  buildEvaluationIds: string[];
}

export interface ProjectPullRequest extends PullRequest {
  projectName: string;
  alert?: PullRequestAlertInfo;
}

export interface Pipeline {
  id: number;
  name: string;
  folder: string;
  revision: number;
  url: string;
}

export interface PipelineRun {
  id: number;
  name: string;
  state: 'unknown' | 'inProgress' | 'canceling' | 'completed';
  result?: 'unknown' | 'succeeded' | 'failed' | 'canceled';
  createdDate: string;
  finishedDate?: string;
  url: string;
}
