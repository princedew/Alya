# Backend work still pending

- **Run the full flow:** Apply the generated PostgreSQL migration, supply real LiveKit/OpenAI credentials and a stable worker UUID, then test start, ready, cancellation, disconnect, and failure paths. So far the backend has only passed builds and type checks.
- **Finish authentication and transport security:** The API verifies JWTs but does not issue them. The gRPC connections use insecure transport, and the server-facing orchestrator methods have no caller authentication.
- **Close lifecycle gaps:** A timed-out start request can leave an assigned job running after the server deletes its room. A worker-completed job also leaves the conversation marked `ACTIVE` until the client ends it.
- **Harden recovery:** Expired jobs are failed, not reassigned. Worker reports have no delivery acknowledgement, and job state changes plus capacity updates are not transactional, so a crash can leave stale capacity or status.
- **Add integration tests:** Cover the server → orchestrator → worker flow, reconnection, duplicate messages, lease expiry, and cleanup before treating the backend as production-ready.

