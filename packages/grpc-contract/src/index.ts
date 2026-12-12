import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import protobuf from "protobufjs";

export const JobStatus = {
  pending: "PENDING",
  assigned: "ASSIGNED",
  starting: "STARTING",
  ready: "READY",
  completed: "COMPLETED",
  failed: "FAILED",
  cancelled: "CANCELLED",
} as const;
export type JobStatus = (typeof JobStatus)[keyof typeof JobStatus];

export interface StartAgentJobRequest {
  conversationId: string;
  roomName: string;
  companionId: string;
}
export interface StartAgentJobResponse { jobId: string; status: JobStatus }
export interface GetJobStatusRequest { conversationId: string }
export interface GetJobStatusResponse { jobId: string; status: JobStatus; workerId?: string; error?: string }
export interface CancelAgentJobRequest { conversationId: string }
export interface CancelAgentJobResponse { jobId: string; status: JobStatus }
export interface WorkerMessage {
  workerId: string; token?: string; maxConcurrentJobs?: number; type: string;
  jobId?: string; error?: string; activeJobIds?: string[]; cpuUsage?: number; ramUsage?: number;
  reportId?: string;
}
export interface OrchestratorMessage {
  type: string; jobId?: string; conversationId?: string; roomName?: string;
  companionId?: string; error?: string; reportId?: string; traceparent?: string; tracestate?: string;
}

const protoPath = fileURLToPath(new URL("../proto/agent_jobs.proto", import.meta.url));
const root = protobuf.parse(readFileSync(protoPath, "utf8")).root;

interface Method {
  path: string;
  requestStream: boolean;
  responseStream: boolean;
  requestSerialize(value: object): Buffer;
  requestDeserialize(buffer: Buffer): unknown;
  responseSerialize(value: object): Buffer;
  responseDeserialize(buffer: Buffer): unknown;
}

function codec(typeName: string) {
  const messageType = root.lookupType(`voiceagent.orchestrator.v1.${typeName}`);
  return {
    serialize(value: object): Buffer {
      const record = value as Record<string, unknown>;
      if ("status" in record && (typeof record.status !== "string" || !Object.values(JobStatus).some((status) => status === record.status))) {
        throw new Error(`Invalid ${typeName}: status`);
      }
      const message = messageType.fromObject(record);
      const error = messageType.verify(message);
      if (error) throw new Error(`Invalid ${typeName}: ${error}`);
      return Buffer.from(messageType.encode(message).finish());
    },
    deserialize(buffer: Buffer): unknown {
      return messageType.toObject(messageType.decode(buffer), { enums: String });
    },
  };
}

function method(name: string): Method {
  const request = codec(`${name}Request`);
  const response = codec(`${name}Response`);
  return {
    path: `/voiceagent.orchestrator.v1.AgentJobs/${name}`,
    requestStream: false,
    responseStream: false,
    requestSerialize: request.serialize,
    requestDeserialize: request.deserialize,
    responseSerialize: response.serialize,
    responseDeserialize: response.deserialize,
  };
}

export const agentJobsService: Record<"StartAgentJob" | "GetJobStatus" | "CancelAgentJob", Method> = {
  StartAgentJob: method("StartAgentJob"),
  GetJobStatus: method("GetJobStatus"),
  CancelAgentJob: method("CancelAgentJob"),
};

const workerRequest = codec("WorkerMessage");
const workerResponse = codec("OrchestratorMessage");
export const workerControlService: Record<"Connect", Method> = {
  Connect: {
    path: "/voiceagent.orchestrator.v1.WorkerControl/Connect",
    requestStream: true, responseStream: true,
    requestSerialize: workerRequest.serialize, requestDeserialize: workerRequest.deserialize,
    responseSerialize: workerResponse.serialize, responseDeserialize: workerResponse.deserialize,
  },
};

