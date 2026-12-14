# Architecture and database design

```mermaid
flowchart LR
  B[Browser] --> W[Next.js]
  W -->|Same-origin REST| A[Express]
  W -->|Authenticated SSE refresh signals| A
  A -->|Tenant-scoped transactions| P[(PostgreSQL)]
  A -->|Authorized snapshot and service bearer| F[FastAPI]
  A -->|Invitation delivery| E[Resend]
  A -->|Upload and download| S[Local volume or S3]
  R[(Redis)] <-->|BullMQ schedules and jobs| J[Worker]
  A -->|Queue scoped analytics requests| R
  J -->|Calculate queued summary| F
  J -->|Claim outbox and write results| P
  J -->|Orphan cleanup| S
```

PostgreSQL owns users, sessions, tenant memberships, projects, tasks, workflows, audit history and the durable outbox. Redis handles queue scheduling. FastAPI computes metrics from the Express snapshot and holds no authoritative business records. The browser receives no service credential. The Render demo runs Express and the worker in one service. Local Compose runs them separately.

```mermaid
erDiagram
  User ||--o{ AuthSession : owns
  AuthSession ||--o{ AuthRefreshToken : rotates
  User ||--o{ OrganizationMembership : holds
  Organization ||--o{ OrganizationMembership : grants
  Organization ||--o{ Invitation : issues
  Organization ||--o{ Team : owns
  Team ||--o{ TeamMembership : grants
  User ||--o{ TeamMembership : holds
  Organization ||--o{ Project : owns
  Project ||--o{ ProjectMembership : grants
  User ||--o{ ProjectMembership : holds
  Project ||--o{ Milestone : contains
  Project ||--o{ Task : contains
  Task o|--o{ Task : parent
  Task ||--o{ Comment : contains
  Task ||--o{ Attachment : contains
  Organization ||--o{ WorkflowRule : owns
  WorkflowRule ||--o{ WorkflowExecution : records
  Organization ||--o{ AuditLog : scopes_logically
  Organization ||--o{ DomainEventOutbox : scopes_by_payload
```

See [the Prisma schema](../packages/database/prisma/schema.prisma) for the authoritative constraints. Audit organization IDs and the tenant in outbox payloads are logical references in this diagram. Access starts with a verified session and organization membership. Project and task restrictions are checked on the server, and the analytics query applies those restrictions before sending data to FastAPI. The API checks referenced assignees and parent tasks within the permitted scope.

Membership composite keys prevent duplicate grants. The partial invitation index permits one pending invitation per tenant and normalized email while retaining invitation history. Unique outbox event keys and notification deduplication keys make retryable writes idempotent. The audit resource and timestamp index supports lookup of the last evidenced task completion. Outbox status and availability indexes support leasing ready rows. These are intended access patterns. A captured `EXPLAIN (ANALYZE, BUFFERS)` on a representative disposable fixture remains required before making performance claims.

## Task edit and retry flow

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as Express
  participant P as PostgreSQL
  participant J as Worker
  B->>A: Edit with last observed version
  A->>P: Check tenant and update by expected version
  alt Version matches
    A->>P: Commit task, audit before/after and outbox
    A-->>B: Updated task and version
    J->>P: Claim available outbox event
    J->>P: Apply effect with deduplication key
  else Version is stale
    A-->>B: 409 Conflict
    B->>A: Reload authoritative task before retrying
  end
```

Login establishes a session and a rotating refresh token. Protected requests validate the user and live session before checking role and resource access. A reused refresh token or logout revokes that session. Routine worker retries retain durable event state. A failed event can be inspected and deliberately retried from the platform administrator interface.

The migration sequence is the initial schema, invitation lifecycle, task versioning, and auth session rotation. See the [recovery runbook](postgresql-recovery.md) for rollout and recovery. The Docker default command currently invokes migration deployment at startup.
