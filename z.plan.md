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
- `findAvailableWorker()` — find a worker with capacity.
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
