import { azureRequest } from '../azure.client';
import type {
  AzureListResponse,
  Pipeline,
  PipelineRun,
} from '../azure.types';

export async function getPipelines(pat?: string): Promise<Pipeline[]> {
  const response = await azureRequest<AzureListResponse<Pipeline>>(
    '/pipelines',
    { pat },
  );

  return response.value;
}

export async function getPipelineRuns(
  pipelineId: number,
  pat?: string,
): Promise<PipelineRun[]> {
  const response = await azureRequest<AzureListResponse<PipelineRun>>(
    `/pipelines/${pipelineId}/runs`,
    { pat },
  );

  return response.value;
}
