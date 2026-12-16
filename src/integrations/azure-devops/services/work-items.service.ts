import { azureRequest, azureTeamRequest } from '../azure.client';
import { AZURE_DEVOPS_CONFIG } from '../azure.config';
import type {
  AzureListResponse,
  IterationWorkItemsResponse,
  SavedQueryData,
  SavedQueryMetadata,
  SprintIteration,
  WorkItem,
  WorkItemQueryResult,
} from '../azure.types';

export async function queryWorkItems(
  wiql: string,
  top?: number,
  pat?: string,
): Promise<WorkItemQueryResult> {
  const path = top !== undefined ? `/wit/wiql?$top=${top}` : '/wit/wiql';
  return azureRequest<WorkItemQueryResult>(path, {
    method: 'POST',
    body: JSON.stringify({ query: wiql }),
    pat,
  });
}

export async function getWorkItemsByIds(
  ids: number[],
  pat?: string,
): Promise<WorkItem[]> {
  if (ids.length === 0) {
    return [];
  }

  const uniqueIds = Array.from(new Set(ids));
  const chunks: number[][] = [];
  for (let i = 0; i < uniqueIds.length; i += 200) {
    chunks.push(uniqueIds.slice(i, i + 200));
  }

  const responses = await Promise.all(
    chunks.map((chunk) =>
      azureRequest<AzureListResponse<WorkItem>>(
        `/wit/workitems?ids=${chunk.join(',')}&$expand=none`,
        { pat },
      ),
    ),
  );

  return responses.flatMap((res) => res.value);
}

const MY_ACTIVE_WORK_ITEMS_WIQL = `
SELECT [System.Id]
FROM WorkItems
WHERE [System.TeamProject] = @project
  AND [System.AssignedTo] = @Me
  AND [System.WorkItemType] <> 'Task'
  AND [System.State] NOT IN ('Closed', 'Done', 'Resolved', 'Removed')
ORDER BY [System.ChangedDate] DESC
`.trim();

const MY_DAILY_TASKS_WIQL = `
SELECT [System.Id]
FROM WorkItems
WHERE [System.TeamProject] = @project
  AND [System.AssignedTo] = @Me
  AND [System.WorkItemType] = 'Task'
  AND [System.State] IN ('New', 'Active')
ORDER BY [System.ChangedDate] DESC
`.trim();

export async function getMyActiveWorkItems(
  top = 50,
  pat?: string,
): Promise<WorkItem[]> {
  const queryResult = await queryWorkItems(MY_ACTIVE_WORK_ITEMS_WIQL, top, pat);
  const ids = (queryResult.workItems ?? []).map((item) => item.id);
  return getWorkItemsByIds(ids, pat);
}

export async function getMyDailyTasks(
  top = 50,
  pat?: string,
): Promise<WorkItem[]> {
  const queryResult = await queryWorkItems(MY_DAILY_TASKS_WIQL, top, pat);
  const ids = (queryResult.workItems ?? []).map((item) => item.id);
  return getWorkItemsByIds(ids, pat);
}

export async function runSavedQuery(
  queryId: string,
  pat?: string,
): Promise<SavedQueryData> {
  const [metadata, queryResult] = await Promise.all([
    azureRequest<SavedQueryMetadata>(`/wit/queries/${queryId}`, { pat }),
    azureRequest<WorkItemQueryResult>(`/wit/wiql/${queryId}`, { pat }),
  ]);

  const ids = (queryResult.workItems ?? []).map((item) => item.id);
  const items = await getWorkItemsByIds(ids, pat);

  return {
    id: metadata.id,
    name: metadata.name,
    items,
  };
}

export async function getCurrentSprint(
  team = AZURE_DEVOPS_CONFIG.team,
  pat?: string,
): Promise<SprintIteration | null> {
  const response = await azureTeamRequest<AzureListResponse<SprintIteration>>(
    '/work/teamsettings/iterations?$timeframe=current',
    { pat, config: { team } },
  );

  return response.value[0] ?? null;
}

export async function getSprintWorkItems(
  iterationId: string,
  team = AZURE_DEVOPS_CONFIG.team,
  pat?: string,
): Promise<WorkItem[]> {
  const response = await azureTeamRequest<IterationWorkItemsResponse>(
    `/work/teamsettings/iterations/${iterationId}/workitems`,
    { pat, config: { team } },
  );

  const ids = response.workItemRelations
    .map((rel) => rel.target?.id)
    .filter((id): id is number => typeof id === 'number');

  return getWorkItemsByIds(ids, pat);
}
