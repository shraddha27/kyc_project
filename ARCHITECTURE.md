# Architecture Note

I separated webhook ingestion from processing because provider acknowledgement should not wait for PostgreSQL. Express verifies the HMAC over the raw bytes, validates the payload, atomically claims the event in Redis, and adds a BullMQ job. The worker then updates the investor and writes an audit event in one Prisma transaction.

```mermaid
flowchart LR
    Provider[Provider] -->|Signed raw JSON| API[Express API]
    API -->|Verify HMAC and validate payload| API
    API -->|SET NX EX processing claim| Redis[(Redis)]
    API -->|Add job| Queue[BullMQ]
    Queue --> Worker[Worker]
    Worker -->|Prisma transaction| DB[(PostgreSQL)]
    Worker -->|Completed marker| Redis
    Client[Client] -->|JWT Bearer token| API
    API -->|Investor and tenant checks| DB
```

Redis uses `SET NX EX` for fast duplicate detection. A short-lived processing key prevents concurrent requests from creating duplicate jobs, while a separate completed marker prevents repeated provider retries from reprocessing a successfully handled event. PostgreSQL's unique `event_id` constraint provides durable protection if Redis state disappears.

The status endpoint uses JWT authentication and performs two authorization checks. The route requires the requested investor ID to match the token's `investor_id`, and the service verifies that the investor's database tenant matches the token's `tenant_id`. The second check is important because a JWT alone does not prove current database ownership.

Given the timebox, I accepted several tradeoffs. Redis and the database are not transactionally coupled, so crash recovery relies on queue retries and Redis expiry. The worker only performs the database update; no real downstream workflow was included. The status endpoint queries `investor_id` inside JSONB because the supplied schema has no relational investor column, which is less efficient than an indexed column.

The repository already contains mocked API tests and real PostgreSQL/Redis tests for duplicate concurrency and worker retry. Next, I would add metrics and alerting for queue depth and failures, structured logs, rate limiting, TLS/private networking, and secret rotation. I would also introduce a transactional outbox if database-backed downstream delivery becomes required. This would make delivery guarantees stronger across Redis or process failures, but would require a schema change and database-owner approval.
