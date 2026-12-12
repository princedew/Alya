import * as grpc from "@grpc/grpc-js";
import { timingSafeEqual } from "node:crypto";
import type {
  CancelAgentJobRequest,
  CancelAgentJobResponse,
  GetJobStatusRequest,
  GetJobStatusResponse,
  StartAgentJobRequest,
  StartAgentJobResponse,
} from "@voice-agent/grpc-contract";
import { JobStatus } from "@voice-agent/grpc-contract";
import { captureError, extractContext, jobAssignmentSeconds, log, withSpan } from "@voice-agent/monitoring";
import {
  cancelAgentJob,
  createAgentJob,
  dispatchJobToWorker,
  findAvailableWorker,
  getJob,
} from "../../state.js";

function failure<T>(callback: grpc.sendUnaryData<T>, error: unknown) {
  log("error", "orchestrator.operation.failed", { error });
  captureError(error, "orchestrator.operation.failed");
  callback({
    code: grpc.status.INTERNAL,
    message: "Orchestrator operation failed",
  });
}

const serverToken = process.env.ORCHESTRATOR_SERVER_TOKEN;
if (!serverToken || serverToken.length < 32)
  throw new Error("ORCHESTRATOR_SERVER_TOKEN must be at least 32 characters");
function authorized(call: grpc.ServerUnaryCall<object, object>): boolean {
  const value = call.metadata.get("authorization")[0];
  if (typeof value !== "string") return false;
  const actual = Buffer.from(value);
  const expected = Buffer.from(`Bearer ${serverToken}`);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export const StartAgentJob: grpc.handleUnaryCall<
  StartAgentJobRequest,
  StartAgentJobResponse
> = (call, callback) => {
  if (!authorized(call))
    return callback({
      code: grpc.status.UNAUTHENTICATED,
      message: "Authentication required",
    });
  const started = performance.now();
  const carrier: Record<string, string> = {};
  for (const key of ["traceparent", "tracestate"]) { const value = call.metadata.get(key)[0]; if (typeof value === "string") carrier[key] = value; }
  void withSpan("agent.job.assign", async (span) => {
    const { conversationId, roomName, companionId } = call.request;
    span.setAttribute("conversation.id", conversationId);
    if (!conversationId || !roomName || !companionId)
      return callback({
        code: grpc.status.INVALID_ARGUMENT,
        message: "Missing job fields",
      });
    const { job, created } = await createAgentJob(
      conversationId,
      roomName,
      companionId,
    );
    if (!created) return callback(null, { jobId: job.id, status: job.status });
    const worker = await findAvailableWorker();
    if (!worker) {
      await cancelAgentJob(conversationId);
      return callback({
        code: grpc.status.RESOURCE_EXHAUSTED,
        message: "No available worker",
      });
    }
    if (!(await dispatchJobToWorker(job, worker.id))) {
      return callback({
        code: grpc.status.UNAVAILABLE,
        message: "Worker disconnected during dispatch",
      });
    }
    callback(null, { jobId: job.id, status: JobStatus.assigned });
  }, extractContext(carrier)).catch((error) => failure(callback, error))
    .finally(() => jobAssignmentSeconds.observe((performance.now() - started) / 1000));
};

export const GetJobStatus: grpc.handleUnaryCall<
  GetJobStatusRequest,
  GetJobStatusResponse
> = (call, callback) => {
  if (!authorized(call))
    return callback({
      code: grpc.status.UNAUTHENTICATED,
      message: "Authentication required",
    });
  void (async () => {
    const job = await getJob(call.request.conversationId);
    if (!job)
      return callback({
        code: grpc.status.NOT_FOUND,
        message: "Job not found",
      });
    callback(null, {
      jobId: job.id,
      status: job.status,
      ...(job.workerId ? { workerId: job.workerId } : {}),
      ...(job.error ? { error: job.error } : {}),
    });
  })().catch((error) => failure(callback, error));
};

export const CancelAgentJob: grpc.handleUnaryCall<
  CancelAgentJobRequest,
  CancelAgentJobResponse
> = (call, callback) => {
  if (!authorized(call))
    return callback({
      code: grpc.status.UNAUTHENTICATED,
      message: "Authentication required",
    });
  void (async () => {
    const job = await cancelAgentJob(call.request.conversationId);
    if (!job)
      return callback({
        code: grpc.status.NOT_FOUND,
        message: "Job not found",
      });
    callback(null, { jobId: job.id, status: job.status });
  })().catch((error) => failure(callback, error));
};
