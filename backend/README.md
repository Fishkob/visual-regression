# Visual Regression Backend – Production Setup

A self-hosted backend for visual regression testing built with **NestJS**, **Prisma**, and **RustFS**.  
It provides REST APIs for screenshot uploads, visual comparisons, and baseline management.  
The backend can run locally or in production using **Docker Compose**.

---

## 1. Project Overview

```
.
├── backend/            # NestJS backend (API, Prisma)
├── frontend/           # Vue 3 frontend (Tailwind)
├── client-sdk/         # Generated OpenAPI client
├── scripts/            # Dev scripts (dev.sh)
├── docker-compose.yml  # Full stack (infra + services)
├── docker-compose.infra.yml  # Infrastructure only
└── package.json        # Root workspace controller
```

This repository uses **pnpm workspaces**. Build and run instructions follow below.

| Variable                        | Description                                                                 | Default                 |
| ------------------------------- | --------------------------------------------------------------------------- | ----------------------- |
| `POSTGRES_HOST`                 | Database host                                                               | `localhost`             |
| `POSTGRES_PORT`                 | Database port                                                               | `5432`                  |
| `POSTGRES_USER`                 | Database user                                                               | `postgres`              |
| `POSTGRES_PASSWORD`             | Database password                                                           | `postgres`              |
| `POSTGRES_DB`                   | Database name                                                               | `vrt`                   |
| `RUSTFS_ENDPOINT`               | Storage host                                                                | `localhost`             |
| `RUSTFS_PORT`                   | Storage port                                                                | `9000`                  |
| `RUSTFS_ACCESS_KEY`             | Storage access key                                                          | `rustfsadmin`           |
| `RUSTFS_SECRET_KEY`             | Storage secret key                                                          | `rustfsadmin`           |
| `RUSTFS_BUCKET`                 | Storage bucket                                                              | `vrt`                   |
| `RUSTFS_USE_SSL`                | Use SSL                                                                     | `false`                 |
| `RUSTFS_PUBLIC_URL`             | Browser-reachable storage base (host of presigned URLs)                     | `http://localhost:9000` |
| `RUSTFS_SIGNED_URL_TTL_SECONDS` | Lifetime of presigned screenshot/render URLs (max `604800`)                 | `3600`                  |
| `RUSTFS_ENSURE_PUBLIC_BUCKET`   | Set an anonymous-read bucket policy on startup (not needed with presigning) | `false`                 |
| `CORS_ORIGIN`                   | Allowed CORS origins                                                        | `http://localhost:5173` |
| `OTEL_EXPORTER_OTLP_ENDPOINT`   | OTLP endpoint for OpenTelemetry tracing (optional — empty = no tracing)     | `""`                    |

For Docker, these are set automatically in `docker-compose.yml`.

---

## 2. OpenTelemetry Tracing (optional)

The backend can export OpenTelemetry traces when the `OTEL_EXPORTER_OTLP_ENDPOINT` environment variable is set (e.g. `http://localhost:4318/v1/traces`). When unset, tracing is completely disabled — no network traffic, no dependencies.

What gets traced:

- **HTTP requests** — every API call produces a span with method, route, status code, and duration
- **Trace ID** — the `X-Trace-Id` response header carries the OpenTelemetry trace ID instead of a UUID

Traces are typically sent to an **OpenTelemetry Collector**, which batches and forwards them to Tempo, Jaeger, or another trace backend. For local development a full observability stack is available in `docker-compose.observability.yml` (Grafana + Tempo + Loki + Prometheus). It is **not** started automatically — only on demand:

```bash
docker compose -f docker-compose.observability.yml up -d
```

---

## 3. Build the Backend

To create a production build:

```bash
cd backend
pnpm install
pnpm run build
```

The compiled output will be placed in `backend/dist/`.

Start the server:

```bash
pnpm run start:prod
```

Or directly with Node:

```bash
node dist/src/main.js
```

---

## 4. Docker Compose Setup (Production)

A production-ready Docker Compose file is available at the repository root:

```bash
# Start all services
docker compose up -d --build
```

This starts PostgreSQL, RustFS, the backend API, worker, and frontend.

For a minimal setup (infrastructure only):

```bash
docker compose -f docker-compose.infra.yml up -d
```

---

## 5. Prepare the Database

The Compose stack applies the committed migrations in the one-shot `db-migrate`
service, which runs as part of `docker compose up`. To run it again explicitly:

```bash
docker compose run --rm db-migrate
```

or locally:

```bash
cd backend
npx prisma migrate deploy
```

---

## 6. Development Scripts

Use the root `dev.sh` script for development:

```bash
# Start everything (Docker)
./scripts/dev.sh docker

# Start with test data
./scripts/dev.sh seed

# Stop containers
./scripts/dev.sh stop

# Delete everything
./scripts/dev.sh delete
```

For local development with hot reload:

```bash
# Start infrastructure only
docker compose -f docker-compose.infra.yml up -d

# Start backend + frontend with hot reload
pnpm run dev
```

---

## 7. Accessing the API

Default base URL:

```
http://localhost:3000/api/v1
```

| Endpoint                     | Description                                                                              |
| ---------------------------- | ---------------------------------------------------------------------------------------- |
| `GET /api/v1/health`         | Full health check (database, storage, queues, worker, sidecar); `x-metrics-key` required |
| `GET /api/v1/health/live`    | Liveness probe (process up, build info); anonymous                                       |
| `GET /api/v1/health/ready`   | Readiness probe (statuses only, no internals); anonymous                                 |
| `GET /api/v1/health/db`      | Database status; `x-metrics-key` required                                                |
| `GET /api/v1/health/storage` | Storage status; `x-metrics-key` required                                                 |
| `GET /api/v1/docs`           | Swagger UI + OpenAPI document (only when `SWAGGER_ENABLED=true`)                         |

Example (the detailed endpoints need the metrics key, which is empty by default):

```bash
curl -H "x-metrics-key: $METRICS_API_KEY" http://localhost:3000/api/v1/health
```

Without a key, use the anonymous probe `GET /api/v1/health/live`.

Expected response (`DetailedHealthDto`; `worker`/`pdf-sidecar` are `skipped` when their URLs are not configured):

```json
{
  "status": "ok",
  "results": {
    "database": "ok",
    "storage": "ok",
    "queues": "ok",
    "worker": "ok",
    "pdf-sidecar": "ok"
  },
  "timestamp": "2026-01-01T00:00:00.000Z",
  "version": "1.0.0",
  "buildInfo": {
    "version": "1.0.0",
    "commitHash": "abc123",
    "buildTime": "2026-01-01T00:00:00.000Z",
    "nodeVersion": "v24.0.0"
  },
  "uptime": 3600,
  "checks": {
    "database": { "status": "ok", "latencyMs": 3 },
    "storage": { "status": "ok", "latencyMs": 4 },
    "queues": {
      "status": "ok",
      "latencyMs": 2,
      "details": { "pending": 0, "processing": 0, "failed": 0 }
    },
    "worker": { "status": "ok", "latencyMs": 5 },
    "pdf-sidecar": { "status": "ok", "latencyMs": 6 }
  }
}
```

---

## 8. Production Checklist

| Area          | Task                                                                                                |
| ------------- | --------------------------------------------------------------------------------------------------- |
| `.env`        | Set production credentials (DB, Storage)                                                            |
| Prisma        | Run `docker compose run --rm db-migrate`                                                            |
| Docker        | Use `docker-compose.yml`                                                                            |
| Logging       | JSON logs via `nestjs-pino` for ELK/Loki                                                            |
| Monitoring    | `/api/v1/health/live` and `/api/v1/health/ready` for probes; `/api/v1/health` needs the metrics key |
| Reverse Proxy | Use Nginx/Traefik for HTTPS termination                                                             |

---

## 9. Complete Startup Flow

```bash
# 1. Clone repository
git clone https://github.com/<owner>/visual-regression.git
cd visual-regression

# 2. Create environment file
cp backend/.env.local.example backend/.env.local  # adjust values

# 3. Start containers and backend
docker compose up -d --build

# 4. Database migrations run in the one-shot db-migrate service
#    (already triggered by `docker compose up`; re-run with:)
docker compose run --rm db-migrate

# 5. Verify the process is up (anonymous probe)
curl http://localhost:3000/api/v1/health/live
```

The detailed `DetailedHealthDto` at `/api/v1/health` needs
`-H "x-metrics-key: $METRICS_API_KEY"` (see [Accessing the API](#7-accessing-the-api)).

---

### Summary

| Purpose            | Command                                            |
| ------------------ | -------------------------------------------------- |
| Start infra        | `docker compose -f docker-compose.infra.yml up -d` |
| Local development  | `pnpm run dev`                                     |
| Start all (Docker) | `./scripts/dev.sh docker`                          |
| Build backend      | `pnpm run build`                                   |
| Run tests          | `pnpm run test`                                    |
| Health check       | `curl http://localhost:3000/api/v1/health`         |

---

## Additional Scripts

```bash
# Lint
pnpm run lint

# Type check
pnpm run typecheck

# Format
pnpm run format
```
