import * as grpc from "@grpc/grpc-js";
import type { CancelAgentJobRequest, CancelAgentJobResponse, GetJobStatusRequest, GetJobStatusResponse, StartAgentJobRequest, StartAgentJobResponse } from "@voice-agent/grpc-contract";
import { JobStatus } from "@voice-agent/grpc-contract";
import { cancelAgentJob, createAgentJob, dispatchJobToWorker, findAvailableWorker, getJob, reserveWorkerCapacity } from "../../state.js";

function failure<T>(callback: grpc.sendUnaryData<T>, error: unknown) {
  console.error(error);
  callback({ code: grpc.status.INTERNAL, message: "Orchestrator operation failed" });
}

export const StartAgentJob: grpc.handleUnaryCall<StartAgentJobRequest, StartAgentJobResponse> = (call, callback) => {
  void (async () => {
    const { conversationId, roomName, companionId } = call.request;
    if (!conversationId || !roomName || !companionId) return callback({ code: grpc.status.INVALID_ARGUMENT, message: "Missing job fields" });
    const { job, created } = await createAgentJob(conversationId, roomName, companionId);
    if (!created) return callback(null, { jobId: job.id, status: job.status });
    const worker = await findAvailableWorker();
    if (!worker || !(await reserveWorkerCapacity(worker.id))) {
      await cancelAgentJob(conversationId);
      return callback({ code: grpc.status.RESOURCE_EXHAUSTED, message: "No available worker" });
    }
    if (!(await dispatchJobToWorker(job, worker.id))) {
      return callback({ code: grpc.status.UNAVAILABLE, message: "Worker disconnected during dispatch" });
    }
    callback(null, { jobId: job.id, status: JobStatus.assigned });
  })().catch((error) => failure(callback, error));
};

export const GetJobStatus: grpc.handleUnaryCall<GetJobStatusRequest, GetJobStatusResponse> = (call, callback) => {
  void (async () => {
    const job = await getJob(call.request.conversationId);
    if (!job) return callback({ code: grpc.status.NOT_FOUND, message: "Job not found" });
    callback(null, { jobId: job.id, status: job.status, ...(job.workerId ? { workerId: job.workerId } : {}), ...(job.error ? { error: job.error } : {}) });
  })().catch((error) => failure(callback, error));
};

export const CancelAgentJob: grpc.handleUnaryCall<CancelAgentJobRequest, CancelAgentJobResponse> = (call, callback) => {
  void (async () => {
    const job = await cancelAgentJob(call.request.conversationId);
    if (!job) return callback({ code: grpc.status.NOT_FOUND, message: "Job not found" });
    callback(null, { jobId: job.id, status: job.status });
  })().catch((error) => failure(callback, error));
};
