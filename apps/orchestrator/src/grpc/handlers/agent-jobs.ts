import * as grpc from "@grpc/grpc-js";
import type {
  CancelAgentJobRequest,
  CancelAgentJobResponse,
  GetJobStatusRequest,
  GetJobStatusResponse,
  StartAgentJobRequest,
  StartAgentJobResponse,
} from "@voice-agent/grpc-contract";

const pending = (callback: grpc.sendUnaryData<never>) =>
  callback({ code: grpc.status.UNIMPLEMENTED, message: "Agent job orchestration is not implemented yet" });

/** Find an available worker, reserve capacity, create a job, and dispatch it over WebSocket. */
export const StartAgentJob: grpc.handleUnaryCall<StartAgentJobRequest, StartAgentJobResponse> = (_call, callback) => {
  pending(callback);
};

/** Read the current job state for the conversation from PostgreSQL. */
export const GetJobStatus: grpc.handleUnaryCall<GetJobStatusRequest, GetJobStatusResponse> = (_call, callback) => {
  pending(callback);
};

/** Request cancellation from the assigned worker and update the job state. */
export const CancelAgentJob: grpc.handleUnaryCall<CancelAgentJobRequest, CancelAgentJobResponse> = (_call, callback) => {
  pending(callback);
};
