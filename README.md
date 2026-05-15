# P2P Crypto Exchange — MVP

A custodial peer-to-peer crypto exchange (testnet/mock-only MVP).

- Backend: NestJS + Postgres + Prisma + Redis (BullMQ) + Socket.IO
- Frontend: Next.js (App Router) + Tailwind + React Query + react-hook-form
- KYC and on-chain transactions are mocked behind adapter interfaces — real Sumsub / Sepolia RPC can be dropped in later without architectural changes
- Double-entry ledger with a parallel `WalletActivity` stream that records every attempted movement (success or failure)
- A single `HotWallet` entity owns one address per chain (one EVM address holds tETH + tUSDC)

## Quick start (Phase 1)

Prerequisites:

- Node 18.19+ / pnpm 10+
- Docker + Docker Compose

```bash
# Install deps
pnpm install

# Boot Postgres + Redis + MinIO
pnpm infra:up

# Copy env and edit if needed
cp .env.example .env

# Run DB migrations + seed
pnpm --filter @exchange/api run db:migrate
pnpm --filter @exchange/api run db:seed

# Start the API and the Web app in parallel
pnpm dev
```

- API: http://localhost:3001 (Swagger at `/api/docs`, WebSocket at `/realtime`)
- Web: http://localhost:3000
- MinIO console: http://localhost:9001 (`minioadmin` / `minioadmin`)
- Postgres: `postgresql://exchange:exchange@localhost:5433/exchange` (host port 5433 to avoid clashing with a local PG)
- Redis: `localhost:6379`

### Seeded accounts

- Admin: `admin@local` / `changeme`
- Alice (KYC approved): `alice@local` / `changeme`
- Bob (KYC approved): `bob@local` / `changeme`

## Architecture

See `docs/decisions/` for architecture decision records and the plan that drove this implementation.

Module breakdown:

|   # | Component (plan)       | Module / location                                     |
| --: | ---------------------- | ----------------------------------------------------- |
|   1 | Frontend               | `apps/web`                                            |
|   2 | API                    | `apps/api`                                            |
|   3 | KYC Service            | `apps/api/src/modules/kyc` (MockKycProvider)          |
|   4 | Buyer/Seller Dashboard | `apps/web/app/dashboard`                              |
|   5 | Create Ad              | `apps/api/src/modules/ads`                            |
|   6 | Order Service          | `apps/api/src/modules/orders`                         |
|   7 | Escrow Service         | `apps/api/src/modules/escrow`                         |
|   8 | Payment Method Service | `apps/api/src/modules/payment-methods`                |
|   9 | Transaction Validation | `apps/api/src/modules/transaction-validation`         |
|  10 | Chat Service           | `apps/api/src/modules/chat`                           |
|  11 | DB                     | Postgres (via Prisma)                                 |
|  12 | Blockchain Service     | `apps/api/src/modules/blockchain` (MockChainProvider) |
|  13 | Exchange Wallet Ledger | `apps/api/src/modules/exchange-wallet-ledger`         |
|  14 | Wallet Transfer        | `apps/api/src/modules/wallet-transfer`                |
|   — | Supporting             | `auth`, `admin`, `disputes`, `notifications`, `email` |

## Phased build status

- [x] Phase 1 — monorepo, Prisma, Auth (cookie-JWT + Google OAuth + lazy TOTP), Mock KYC
- [x] Phase 2 — BlockchainService mock, TransactionValidation, WalletLedger, WalletTransfer (deposits/withdrawals)
- [x] Phase 3 — PaymentMethods, Ads + Marketplace + Dashboard tabs
- [x] Phase 4 — Orders + Escrow + payment-proof
- [x] Phase 5 — Chat (Socket.IO) + Disputes
- [x] Phase 6 — Admin panel + rate limits + audit log + integration tests

## End-to-end walkthrough

After `pnpm dev`:

1. Log in as Alice (`alice@local` / `changeme`).
2. Go to **Wallet** → click _Simulate deposit_ for tETH (the dev-only mocked-chain helper credits her hot-wallet share via the ledger). After ~5 seconds her **Available** balance increases.
3. Click **Post ad** → pick `SELL tETH`, set a price, total `0.5`, min `10 USD`, max `200 USD`, choose a payment method. Submitting locks the 0.5 tETH into Alice's `ESCROW` account.
4. Log in as Bob (`bob@local` / `changeme`), open the **Marketplace** and click _Buy_ on Alice's ad. Enter a fiat amount and place the order. The order timer starts a 30-minute pay-window (configurable via `ORDER_BUYER_PAY_TIMEOUT_MS`).
5. As Alice, accept the order. As Bob, upload a payment proof (image or PDF) which is signed and PUT directly to MinIO (`exchange` bucket) — that flips the order to PAID. As Alice, click **Release** to flip it to COMPLETED. The ledger now shows the entries on the **Admin → Ledger explorer** page.
6. To test disputes, open the order as Bob and click _Open dispute_. Switch to the admin (`admin@local`) and resolve it from **Admin → Dispute console**.

## Testnet faucets (for the future real-chain integration)

The MVP runs on a mock chain provider — no actual blockchain calls happen. When you swap in a real `BlockchainService` implementation for Sepolia, these faucets are the relevant ones:

- Sepolia ETH: https://www.alchemy.com/faucets/ethereum-sepolia or https://sepoliafaucet.com
- Test USDC on Sepolia: deploy your own mock ERC-20 or use Circle's faucet at https://faucet.circle.com

## Tests

```bash
pnpm --filter @exchange/api test
```

The MVP covers:

- `ledger.service.spec.ts` — zero-sum invariant unit test
- `fee.service.spec.ts` — fee math
- `transaction-validation.service.spec.ts` — order state machine (happy path, dispute branches, illegal transitions)

Writing this line to create a PR for bugbot review
