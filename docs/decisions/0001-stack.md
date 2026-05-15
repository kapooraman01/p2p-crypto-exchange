# ADR-0001: Tech stack

## Status
Accepted.

## Context
Building a custodial P2P crypto exchange MVP that must support: a financial double-entry ledger, an escrow state machine, real-time chat, an admin panel, a mocked blockchain integration, and an interchangeable KYC provider.

## Decision
- **Backend**: NestJS (TypeScript, non-strict).
- **Database**: PostgreSQL via Prisma. Postgres chosen over MongoDB because the ledger requires multi-row atomic writes, FK integrity, zero-sum invariants enforced at the DB level, and SQL joins for reporting.
- **Queues / background work**: BullMQ on Redis. Required for: deposit confirmation polling, withdrawal broadcast/confirmation, order timers (30 min buyer-pay, 30 min seller-release), reconciliation cron, mock chain confirmation ticker, mock KYC auto-approve delay.
- **Realtime**: Socket.IO (NestJS gateway).
- **Frontend**: Next.js App Router + Tailwind + React Query + react-hook-form + zod.
- **Cookies**: `HttpOnly; Secure; SameSite=Lax` JWTs (access 15 min, refresh rotating).
- **Decimal math**: Postgres `NUMERIC(38, 18)` for crypto, `NUMERIC(20, 8)` for fiat; `decimal.js` on the backend.

## Consequences
- Single primary DB; ops simplicity.
- BullMQ requires Redis as an infrastructure dependency.
- Decimal types must be handled carefully across the API boundary (string serialization).
