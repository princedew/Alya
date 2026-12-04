import * as grpc from "@grpc/grpc-js";
import { agentJobsService } from "@voice-agent/grpc-contract";
import { CancelAgentJob, GetJobStatus, StartAgentJob } from "./handlers/agent-jobs.js";

export async function startGrpcServer(port: number) {
  const server = new grpc.Server();
  server.addService(agentJobsService, { StartAgentJob, GetJobStatus, CancelAgentJob });
  await new Promise<void>((resolve, reject) => {
    server.bindAsync(`0.0.0.0:${port}`, grpc.ServerCredentials.createInsecure(), (error) =>
      error ? reject(error) : resolve());
  });
  console.log(`Orchestrator gRPC listening on ${port}`);
  return server;
}
