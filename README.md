# Voice agent v1

Fresh Bun/Turborepo starter for the architecture in [`z.plan.md`](./z.plan.md).

## Apps

- `apps/web`: Vela landing page and NextAuth sign-in connected to the Express auth API.
- `apps/server`: Express API, conversation lifecycle, LiveKit room setup, and gRPC client.
- `apps/orchestrator`: gRPC API and worker stream, scheduling, and PostgreSQL job state.
- `apps/agent-worker`: gRPC worker client and LiveKit voice sessions.
- `packages/db`: Drizzle schema, Neon connection helper, and migration config.

The server implements the conversation lifecycle. The orchestrator assigns jobs and tracks worker capacity. Each worker connects to the orchestrator, joins its assigned LiveKit room, and runs an `AgentSession` with Gemini STT, LLM, and TTS.

## Start

Install [Bun](https://bun.com), run `bun install`, then copy the root `.env.example` to a root `.env` and replace its dummy credentials with your Neon, LiveKit, Gemini, and authentication values. All four apps read that one private `.env` file; it is ignored by Git. Run **`bun run dev:all`** from the repository root to start the Next.js web app, Express API, orchestrator, and agent worker together. `bun run dev` is equivalent. Stop all four with Ctrl+C. The server health endpoint is `http://localhost:4000/health`. External dependencies must be configured separately.

Registration works with the database and auth settings configured. LiveKit and Gemini credentials are needed when starting voice conversations; without them, the voice worker cannot run.

Run `bun run check-types` or `bun run build` to check the workspace. Define tables in `packages/db/src/schema.ts`, then use `bun run db:generate` and `bun run db:migrate` to manage schema changes. Run `bun run db:seed` to insert the initial companion presets idempotently.

## Authentication

Set different `AUTH_JWT_SECRET` and `AUTH_REFRESH_JWT_SECRET` values, each at least 32 characters. Passwords are stored as salted scrypt hashes. Accounts with hashes from another scheme need a password migration before they can log in.

| Route | Purpose |
|---|---|
| `POST /auth/register` with `{ "email", "password", "name"? }` | Create an account and issue tokens. Passwords must have at least 12 characters. |
| `POST /auth/login` with `{ "email", "password" }` | Issue tokens for an existing account. |
| `POST /auth/refresh` with `{ "refreshToken" }` | Rotate the refresh token and issue a new access token. Use the replacement refresh token for the next refresh. |
| `POST /auth/logout` with `{ "refreshToken" }` | Revoke the token family and return `204`. |

Registration, login, and refresh return `{ "userId", "accessToken", "refreshToken", "tokenType": "Bearer", "expiresIn": 900 }`. Send the access token as `Authorization: Bearer <accessToken>` on protected routes. Access tokens expire after 15 minutes; refresh tokens expire after 30 days. Refresh-token reuse revokes the entire token family. Logout also invalidates that family's access tokens immediately. Store refresh tokens securely and avoid parallel refresh requests for the same token.

## Conversation API

| Route | Purpose |
|---|---|
| `GET /companions` | List preset names, natures, and communication styles without private prompt or voice configuration. |
| `POST /conversations` with `{ "companionId": "<uuid>" }` | Create a conversation and LiveKit room, start an agent job, and return the participant token and room details. |
| `GET /conversations?limit=20` | List the signed-in user's recent conversations, newest first. |
| `GET /conversations/:id` | Get the user's conversation details. |
| `POST /conversations/:id/join` | Issue a new room token for an owned, active conversation. |
| `GET /conversations/:id/status` | Get conversation and orchestrator job status. |
| `DELETE /conversations/:id` | Cancel the job, end the conversation, and delete the LiveKit room. |

The server connects to `ORCHESTRATOR_GRPC_ADDRESS` (default `localhost:50051`) using `ORCHESTRATOR_SERVER_TOKEN` for unary RPC authentication. Set the same `ORCHESTRATOR_WORKER_TOKEN` on the orchestrator and workers. Both tokens must be at least 32 characters. Without TLS, the orchestrator listens only on loopback and clients reject remote addresses. For remote connections, set the orchestrator certificate and key plus `ORCHESTRATOR_GRPC_CA_FILE` on both clients. Give each worker a stable `WORKER_ID` UUID and persist its report file across restarts (`WORKER_REPORTS_FILE`, default in its working directory). The worker registers over `WorkerControl.Connect`, sends a heartbeat every five seconds, and retains progress reports until acknowledged. It reconnects if the stream drops. After 25 seconds without the orchestrator, it closes its sessions and exits so it cannot outlive their leases. Apply the generated database migrations before starting the services.

The worker reads the companion's `systemPrompt`, name, communication style, nature, and `voiceConfig` from PostgreSQL. Gemini handles speech-to-text, the LLM, and text-to-speech through `GOOGLE_API_KEY`. Set their defaults with `GEMINI_STT_MODEL`, `GEMINI_LLM_MODEL`, `GEMINI_TTS_MODEL`, and `GEMINI_TTS_VOICE`. Supported `voiceConfig` keys are `voice`, `sttModel`, `llmModel`, and `ttsModel`; an `llmModel` override is used only when it begins with `gemini-`. Existing OpenAI preset voice names are mapped to Gemini voices at runtime. Set credentials and model defaults in `.env` using `.env.example`.

Monitoring setup and metric definitions are in [infrastructure/monitoring/README.md](infrastructure/monitoring/README.md).
