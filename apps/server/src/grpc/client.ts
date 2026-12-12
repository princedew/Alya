import * as grpc from "@grpc/grpc-js";
import { readFileSync } from "node:fs";
import {
  agentJobsService,
  JobStatus,
  type CancelAgentJobRequest,
  type CancelAgentJobResponse,
  type GetJobStatusRequest,
  type GetJobStatusResponse,
  type StartAgentJobRequest,
  type StartAgentJobResponse,
} from "@voice-agent/grpc-contract";
import { z } from "zod";
import { config } from "../config.js";
import { injectContext, withSpan } from "@voice-agent/monitoring";

const AgentJobsClient = grpc.makeGenericClientConstructor(agentJobsService, "AgentJobs");
const credentials = config.ORCHESTRATOR_GRPC_CA_FILE
  ? grpc.credentials.createSsl(readFileSync(config.ORCHESTRATOR_GRPC_CA_FILE))
  : grpc.credentials.createInsecure();
if (!config.ORCHESTRATOR_GRPC_CA_FILE && !/^(localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(config.ORCHESTRATOR_GRPC_ADDRESS))
  throw new Error("Remote orchestrator connections require ORCHESTRATOR_GRPC_CA_FILE");
const client = new AgentJobsClient(config.ORCHESTRATOR_GRPC_ADDRESS, credentials);
const statusSchema = z.enum(JobStatus);
const startResponseSchema = z.object({ jobId: z.uuid(), status: statusSchema });
const statusResponseSchema = z.object({ jobId: z.uuid(), status: statusSchema, workerId: z.uuid().optional(), error: z.string().optional() });
const cancelResponseSchema = z.object({ jobId: z.uuid(), status: statusSchema });

function unary<Request extends object, Response>(
  method: typeof agentJobsService.StartAgentJob,
  request: Request,
  responseSchema: z.ZodType<Response>,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    client.makeUnaryRequest(
      method.path,
      method.requestSerialize,
      (buffer: Buffer) => {
        const parsed = responseSchema.safeParse(method.responseDeserialize(buffer));
        if (!parsed.success) throw new Error("Invalid orchestrator response", { cause: parsed.error });
        return parsed.data;
      },
      request,
      (() => { const metadata = new grpc.Metadata(); metadata.set("authorization", `Bearer ${config.ORCHESTRATOR_SERVER_TOKEN}`); for (const [key, value] of Object.entries(injectContext({}))) metadata.set(key, value); return metadata; })(),
      { deadline: Date.now() + 5000 },
      (error, response) => {
        if (error) reject(error);
        else if (response === undefined) reject(new Error("Empty orchestrator response"));
        else resolve(response);
      },
    );
  });
}

export const startAgentJob = (request: StartAgentJobRequest): Promise<StartAgentJobResponse> =>
  withSpan("agent.job.request", () => unary(agentJobsService.StartAgentJob, request, startResponseSchema));
export const getAgentJobStatus = (request: GetJobStatusRequest): Promise<GetJobStatusResponse> =>
  unary(agentJobsService.GetJobStatus, request, statusResponseSchema);
export const cancelAgentJob = (request: CancelAgentJobRequest): Promise<CancelAgentJobResponse> =>
  unary(agentJobsService.CancelAgentJob, request, cancelResponseSchema);

