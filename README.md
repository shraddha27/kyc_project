# KYC webhook status

Express and TypeScript API for receiving KYC webhooks and exposing investor status.

## Requirements

- Node.js 20+
- PostgreSQL
- Redis

## Run locally

```bash
npm install
cp .env.example .env
docker compose up -d postgres redis
npx prisma generate
npx prisma migrate dev --name init
```


Start the API and worker in separate terminals:

```bash
npm run dev:api
npm run dev:worker
```

Health check: `GET http://localhost:3000/health`

Run tests:

```bash
npm test
```

The Docker Compose services are PostgreSQL and Redis. The API and worker run on the host and use the host ports configured in `.env.example`.

## Main endpoints

- `POST /webhooks/kyc`
- `GET /investors/:id/kyc-status`

The webhook signature is HMAC-SHA256 over the raw JSON body. Redis prevents concurrent duplicate delivery, BullMQ handles background processing, and Prisma updates the investor and stores the event in one transaction.

The investor status endpoint requires a JWT Bearer token with matching `tenant_id` and `investor_id` claims.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the architecture decisions, failure behavior, and tradeoffs.

See [AI_USAGE_REVIEW.md](AI_USAGE_REVIEW.md) for the AI assistance review and validation performed.
