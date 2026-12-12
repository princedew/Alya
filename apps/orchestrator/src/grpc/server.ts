import * as grpc from "@grpc/grpc-js";
import { readFileSync } from "node:fs";
import { agentJobsService, workerControlService } from "@voice-agent/grpc-contract";
import { log } from "@voice-agent/monitoring";
import { CancelAgentJob, GetJobStatus, StartAgentJob } from "./handlers/agent-jobs.js";
import { Connect } from "./handlers/worker-control.js";

export async function startGrpcServer(port: number) {
  const server = new grpc.Server();
  server.addService(agentJobsService, { StartAgentJob, GetJobStatus, CancelAgentJob });
  server.addService(workerControlService, { Connect });
  const certFile = process.env.ORCHESTRATOR_GRPC_CERT_FILE;
  const keyFile = process.env.ORCHESTRATOR_GRPC_KEY_FILE;
  if (!!certFile !== !!keyFile) throw new Error("Both ORCHESTRATOR_GRPC_CERT_FILE and ORCHESTRATOR_GRPC_KEY_FILE are required for TLS");
  const credentials = certFile && keyFile
    ? grpc.ServerCredentials.createSsl(null, [{ cert_chain: readFileSync(certFile), private_key: readFileSync(keyFile) }])
    : grpc.ServerCredentials.createInsecure();
  const host = certFile ? (process.env.ORCHESTRATOR_GRPC_HOST ?? "0.0.0.0") : "127.0.0.1";
  await new Promise<void>((resolve, reject) => {
    server.bindAsync(`${host}:${port}`, credentials, (error) =>
      error ? reject(error) : resolve());
  });
  log("info", "orchestrator.started", { port });
  return server;
}
