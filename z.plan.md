# Custom Voice Agent Orchestration

## 1. Architecture decisions

| Area | Choice |
|---|---|
| Server → Orchestrator | gRPC |
| Orchestrator → Workers | Persistent WebSocket |
| Database | PostgreSQL only |
| Audio transport | LiveKit SFU / WebRTC |
| Voice pipeline | Keep LiveKit `AgentSession`, Agent, STT, LLM and TTS |

**Goal:** Replace LiveKit's worker registration, dispatch and job orchestration with our own control plane, while keeping LiveKit for real-time audio and the voice pipeline.

## 2. Three applications

# Custom Voice Agent Orchestration

## 1. Architecture decisions


| Area                   | Choice                                               |
| ---------------------- | ---------------------------------------------------- |
| Server → Orchestrator  | Unary gRPC                                           |
| Orchestrator → Workers | Bidirectional gRPC streaming                         |
| Worker → Orchestrator  | Same bidirectional gRPC stream                       |
| Database               | PostgreSQL only                                      |
| Audio transport        | LiveKit SFU / WebRTC                                 |
| Voice pipeline         | Keep LiveKit `AgentSession`, Agent, STT, LLM and TTS |


**Goal:** Replace LiveKit's worker registration, dispatch and job orchestration with our own control plane, while keeping LiveKit for real-time audio and the voice pipeline.

**Communication approach:**

- Server communicates with the orchestrator using unary gRPC.
- Each worker establishes a persistent bidirectional gRPC stream with the orchestrator.
- Both orchestrator and worker can independently send messages through the same stream.
- Protobuf defines the communication contracts between orchestrator and workers.

## 2. Three applications

### A. Express server

Owns authentication and the user-facing conversation lifecycle.

**Controllers**

- `startConversationController()` — handle the Start Conversation request.
- `getConversationController()` — fetch conversation details.
- `getConversationStatusController()` — return the current conversation/agent status.
- `endConversationController()` — end the conversation.

**Service functions**

- `createConversation()` — create the PostgreSQL conversation record.
- `createLiveKitRoom()` — create the LiveKit room.
- `generateUserToken()` — create the frontend participant token.
- `startAgentJob()` — call the orchestrator over gRPC.
- `getAgentJobStatus()` — fetch the orchestrator job status.
- `cancelAgentJob()` — request job cancellation.
- `endConversation()` — update conversation state and trigger cleanup.

### B. Custom orchestrator

Owns worker connections, scheduling, job assignment, status and recovery.

**gRPC methods exposed to the server**

- `StartAgentJob()` — find a worker and assign a job.
- `GetJobStatus()` — return the job's current status.
- `CancelAgentJob()` — request job cancellation.

**Worker connection functions**

- `handleWorkerConnection()` — handle a new worker gRPC stream.
- `authenticateWorker()` — verify worker identity.
- `registerWorker()` — register worker details in PostgreSQL.
- `disconnectWorker()` — handle worker disconnection.
- `handleWorkerMessage()` — route incoming worker messages.
- `updateWorkerHeartbeat()` — update last-seen time.

**Scheduling and job functions**

- `findAvailableWorker()` — find a worker with capacity.
- `reserveWorkerCapacity()` — reserve a session slot.
- `createAgentJob()` — create the job record.
- `dispatchJobToWorker()` — send the job through the worker's gRPC stream.
- `handleJobAccepted()` / `handleJobRejected()` — process the worker's response.
- `handleSessionReady()` — mark the agent session ready.
- `completeAgentJob()` / `failAgentJob()` — finish the job and release capacity.
- `cancelAgentJob()` — send cancellation to the worker.

**Reliability functions**

- `monitorWorkerHealth()` — detect missed heartbeats.
- `detectExpiredJobs()` — find jobs with expired leases.
- `recoverAgentJob()` — recover or reassign a job after failure.
- `reconcileWorkerJobs()` — compare worker-reported jobs with PostgreSQL state.
- `drainWorker()` — stop new assignments during graceful shutdown.

### C. Agent worker

Owns job execution and the actual voice session.

**Worker lifecycle**

- `connectToOrchestrator()` — establish a persistent bidirectional gRPC stream.
- `registerWithOrchestrator()` — register worker identity and capacity through the stream.
- `sendHeartbeat()` — periodically send heartbeat messages through the stream.
- `handleOrchestratorMessage()` — process incoming job dispatch, cancellation and drain messages.
- `disconnectFromOrchestrator()` — close the gRPC stream gracefully.

**Job handling**

- `handleJobDispatch()` — receive and validate a job.
- `acceptJob()` / `rejectJob()` — accept or reject the assignment.
- `startAgentJob()` — start the job's LiveKit and agent lifecycle.
- `stopAgentJob()` — stop an active job.
- `reportJobStatus()` — report progress to the orchestrator through the stream.
- `releaseJobResources()` — clean up local resources.

**LiveKit functions**

- `generateAgentToken()` — generate the worker participant token.
- `connectToLiveKitRoom()` — connect the worker to the assigned room.
- `disconnectFromLiveKitRoom()` — leave the room.
- `handleRoomEvents()` — handle participant and room events.

**Voice-agent functions**

- `createAgent()` — configure the companion and its instructions.
- `createAgentSession()` — initialize `AgentSession`.
- `startAgentSession()` — run the voice session in the room.
- `stopAgentSession()` — stop and clean up the session.
- `handleAgentError()` — handle STT, LLM, TTS and session errors.

## 3. Start-conversation flow

```
CLIENT
  │ Start conversation
  ▼
EXPRESS SERVER
  ├─ startConversationController()
  ├─ createConversation()
  ├─ createLiveKitRoom()
  ├─ generateUserToken()
  └─ startAgentJob() ─────────────── Unary gRPC
                                      │
                                      ▼
                                ORCHESTRATOR
                                  ├─ StartAgentJob()
                                  ├─ findAvailableWorker()
                                  ├─ reserveWorkerCapacity()
                                  ├─ createAgentJob()
                                  └─ dispatchJobToWorker()
                                           │
                                           │ Bidirectional gRPC stream
                                           ▼
                                      AGENT WORKER
                                        ├─ handleJobDispatch()
                                        ├─ acceptJob()
                                        ├─ startAgentJob()
                                        ├─ connectToLiveKitRoom()
                                        ├─ createAgent()
                                        ├─ createAgentSession()
                                        └─ startAgentSession()
                                               │
                                               └─ reportJobStatus()
                                                  (gRPC stream)
```

Each worker maintains a persistent bidirectional gRPC stream with the orchestrator.

**Worker → Orchestrator messages:**

- Worker registration
- Heartbeat
- Job accepted / rejected
- Session ready
- Job completed / failed

**Orchestrator → Worker messages:**

- Job dispatch
- Job cancellation
- Worker drain

The frontend receives its LiveKit token and joins the room. It can show a waiting state until the worker reports that the agent session is ready.

## 4. Suggested folder structure

```text
apps/
├── server/src/
│   ├── controllers/
│   ├── services/
│   └── grpc/
│
├── orchestrator/src/
│   ├── grpc/
│   │   ├── server/
│   │   ├── clients/
│   │   └── handlers/
│   ├── workers/
│   ├── scheduler/
│   ├── jobs/
│   └── main.ts
│
└── agent-worker/src/
    ├── orchestrator/
    │   ├── client/
    │   ├── handlers/
    │   └── messages/
    ├── worker/
    ├── jobs/
    ├── livekit/
    ├── agent/
    └── main.ts

packages/
└── proto/
    ├── worker.proto
    └── generated/
```

## 5. Responsibility boundaries


| Application  | Owns                                                                    |
| ------------ | ----------------------------------------------------------------------- |
| Server       | Users, conversations, room creation and user tokens                     |
| Orchestrator | Worker registry, capacity, job assignment, job state and recovery       |
| Agent worker | LiveKit connection, `AgentSession`, STT → LLM → TTS and session cleanup |


**Important:**

- The orchestrator decides *where* a job runs.
- The worker decides *how* the voice session runs.
- LiveKit transports the real-time audio; it is not our worker scheduler.
- gRPC handles control-plane communication, not audio streaming.

## 6. Reliability considerations

- Each worker maintains one persistent bidirectional gRPC stream.
- Workers periodically send heartbeats (e.g. every 5 seconds).
- The orchestrator tracks `lastHeartbeatAt` and marks workers unhealthy when heartbeats expire.
- Worker reconnection should trigger registration and job reconciliation.
- PostgreSQL remains the source of truth for worker and job state.
- Use job IDs for message correlation and idempotent message handling.
- Use leases to track job ownership and prevent stale workers from receiving new assignments.
- A disconnected worker does not automatically mean its running session has stopped; recovery must account for this.

## 7. Implementation order

1. Define worker communication contracts using Protocol Buffers.
2. Implement the orchestrator gRPC server and worker bidirectional streaming RPC.
3. Implement worker gRPC client and persistent stream connection.
4. Implement worker registration and authentication.
5. Implement worker heartbeats and connection tracking.
6. Implement server gRPC client and orchestrator unary methods.
7. Implement PostgreSQL worker/job records and atomic capacity reservation.
8. Implement worker selection and gRPC job dispatch.
9. Implement job acceptance, ready, completion and failure reporting.
10. Implement worker LiveKit connection and `AgentSession`.
11. Add leases, recovery, reconciliation and graceful draining.



### A. Express server

Owns authentication and the user-facing conversation lifecycle.

**Controllers**
- `startConversationController()` — handle the Start Conversation request.
- `getConversationController()` — fetch conversation details.
- `getConversationStatusController()` — return the current conversation/agent status.
- `endConversationController()` — end the conversation.

**Service functions**
- `createConversation()` — create the PostgreSQL conversation record.
- `createLiveKitRoom()` — create the LiveKit room.
- `generateUserToken()` — create the frontend participant token.
- `startAgentJob()` — call the orchestrator over gRPC.
- `getAgentJobStatus()` — fetch the orchestrator job status.
- `cancelAgentJob()` — request job cancellation.
- `endConversation()` — update conversation state and trigger cleanup.

### B. Custom orchestrator

Owns worker connections, scheduling, job assignment, status and recovery.

**gRPC methods exposed to the server**
- `StartAgentJob()` — find a worker and assign a job.
- `GetJobStatus()` — return the job's current status.
- `CancelAgentJob()` — request cancellation.

**Worker connection functions**
- `handleWorkerConnection()` — handle a new WebSocket connection.
- `authenticateWorker()` — verify worker identity.
- `registerWorker()` — register worker details in PostgreSQL.
- `disconnectWorker()` — handle worker disconnection.
- `handleWorkerMessage()` — route incoming worker messages.
- `updateWorkerHeartbeat()` — update last-seen time.

**Scheduling and job functions**
- `findAvailableWorker()` — find a worker with capacity. ///
- `reserveWorkerCapacity()` — reserve a session slot.
- `createAgentJob()` — create the job record.
- `dispatchJobToWorker()` — send the job over WebSocket.
- `handleJobAccepted()` / `handleJobRejected()` — process the worker's response.
- `handleSessionReady()` — mark the agent session ready.
- `completeAgentJob()` / `failAgentJob()` — finish the job and release capacity.
- `cancelAgentJob()` — send cancellation to the worker.

**Reliability functions**
- `monitorWorkerHealth()` — detect missed heartbeats.
- `detectExpiredJobs()` — find jobs with expired leases.
- `recoverAgentJob()` — recover or reassign a job after failure.
- `reconcileWorkerJobs()` — compare worker-reported jobs with PostgreSQL state.
- `drainWorker()` — stop new assignments during graceful shutdown.

### C. Agent worker

Owns job execution and the actual voice session.

**Worker lifecycle**
- `connectToOrchestrator()` — open the WebSocket connection.
- `registerWithOrchestrator()` — register worker and capacity.
- `sendHeartbeat()` — periodically report that the worker is alive.
- `handleOrchestratorMessage()` — process orchestrator messages.
- `disconnectFromOrchestrator()` — close the connection gracefully.

**Job handling**
- `handleJobDispatch()` — receive and validate a job.
- `acceptJob()` / `rejectJob()` — accept or reject the assignment.
- `startAgentJob()` — start the job's LiveKit and agent lifecycle.
- `stopAgentJob()` — stop an active job.
- `reportJobStatus()` — report progress to the orchestrator.
- `releaseJobResources()` — clean up local resources.

**LiveKit functions**
- `generateAgentToken()` — generate the worker participant token.
- `connectToLiveKitRoom()` — connect the worker to the assigned room.
- `disconnectFromLiveKitRoom()` — leave the room.
- `handleRoomEvents()` — handle participant and room events.


**Voice-agent functions**
- `createAgent()` — configure the companion and its instructions.
- `createAgentSession()` — initialize `AgentSession`.
- `startAgentSession()` — run the voice session in the room.
- `stopAgentSession()` — stop and clean up the session.
- `handleAgentError()` — handle STT, LLM, TTS and session errors.

## 3. Start-conversation flow

```text
CLIENT
  │ Start conversation
  ▼
EXPRESS SERVER
  ├─ startConversationController()
  ├─ createConversation()
  ├─ createLiveKitRoom()
  ├─ generateUserToken()
  └─ startAgentJob() ─────────────── gRPC
                                      │
                                      ▼
                                ORCHESTRATOR
                                  ├─ StartAgentJob()
                                  ├─ findAvailableWorker()
                                  ├─ reserveWorkerCapacity()
                                  ├─ createAgentJob()
                                  └─ dispatchJobToWorker() ── WebSocket
                                                               │
                                                               ▼
                                                          AGENT WORKER
                                                            ├─ handleJobDispatch()
                                                            ├─ acceptJob()
                                                            ├─ startAgentJob()
                                                            ├─ connectToLiveKitRoom()
                                                            ├─ createAgent()
                                                            ├─ createAgentSession()
                                                            └─ startAgentSession()
                                                               │
                                                               └─ reportJobStatus()
                                                                  (WebSocket)
```

The frontend receives its LiveKit token and joins the room. It can show a waiting state until the worker reports that the agent session is ready.

## 4. Suggested folder structure

```text
apps/
├── server/src/
│   ├── controllers/
│   ├── services/
│   └── grpc/
│
├── orchestrator/src/
│   ├── grpc/
│   │   └── handlers/
│   ├── websocket/
│   │   └── handlers/
│   ├── workers/
│   ├── scheduler/
│   ├── jobs/
│   └── main.ts
│
└── agent-worker/src/
    ├── orchestrator/
    ├── worker/
    ├── jobs/
    ├── livekit/
    ├── agent/
    └── main.ts
```

## 5. Responsibility boundaries

| Application | Owns |
|---|---|
| Server | Users, conversations, room creation and user tokens |
| Orchestrator | Worker registry, capacity, job assignment, job state and recovery |
| Agent worker | LiveKit connection, `AgentSession`, STT → LLM → TTS and session cleanup |

**Important:** The orchestrator decides *where* a job runs. The worker decides *how* the voice session runs. LiveKit transports the real-time audio; it is not our worker scheduler.

## 6. Implementation order

1. Worker registration over WebSocket.
2. Worker heartbeats and connection tracking.
3. Orchestrator gRPC server and server client.
4. PostgreSQL worker/job records and atomic capacity reservation.
5. Worker selection and WebSocket job dispatch.
6. Job acceptance, ready, completion and failure reporting.
7. Worker connects to LiveKit and starts `AgentSession`.
8. Add leases, recovery, reconciliation and graceful draining.
