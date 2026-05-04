# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Mission

SubletSecure is a trust layer for student sublets. The goal is to displace incumbents (e.g. Ohana) that charge ~6% of the deposit. Every architectural decision should pull toward **transparency**, **per-state legal compliance**, and **never custody-ing user funds in our own bank balance**.

When making trade-offs, default to: cheaper for the tenant, more evidence in the audit trail, fewer "trust us" moments.

## Commands

All commands run from the repo root unless noted.

```bash
npm install                # install all workspaces
npm run dev                # api on :8787 + web on :5173 (proxied) in parallel
npm run dev:api            # api only
npm run dev:web            # web only

npm run typecheck          # strict TS across every workspace
npm run build              # build shared → db → api → web (in order)
npm run test               # node --test on shared + db (no UI tests yet)

# Drizzle / Neon (requires DATABASE_URL in env)
npm run db:generate        # generate SQL from packages/db/src/schema.ts
npm run db:migrate         # apply ./packages/db/drizzle/* to Neon
npm run db:push            # push schema directly without migrations (dev only)
npm run db:studio          # browser-based DB explorer
```

Run a single shared-package test file:

```bash
cd packages/shared
node --test --import tsx src/state-machine.test.ts
```

## Architecture

### Workspace layout

```
apps/web          # Vite + React + TS frontend
apps/api          # Hono on Node, deployable to Vercel
packages/db       # Drizzle ORM schema, Neon client, migrations
packages/shared   # State machine + compliance logic (browser- and node-safe)
```

`packages/shared` is **the** source of truth for business rules. The same `resolveCompliance()` and state machine guards run on both sides — this is intentional. A drift between server-computed fees and client-displayed fees is a trust violation, not a bug.

### The sublet state machine (load-bearing)

```
DRAFT ──fund──▶ FUNDED ──MOVE_IN evidence──▶ ACTIVE ──MOVE_OUT evidence──▶ PENDING_RELEASE ──approve──▶ RELEASED
                  │                              │                                │
                  └────────── DISPUTED ◀─────────┴────────────────────────────────┘
                              (resolves back to ACTIVE or RELEASED)
```

**Three rules that must never be violated:**

1. The only writer of `sublets.status` is `apps/api/src/lib/transition.ts::transitionSublet`. Every status change goes through this function so the audit row in `sublet_state_transitions` and the status update either both land or neither does. Do not write `db.update(sublets).set({ status: ... })` anywhere else.
2. Legality is enforced by `assertTransition()` in `packages/shared/src/state-machine.ts`. If you add a new status, update `VALID_TRANSITIONS` first, then write code against it.
3. `sublet_state_transitions` is **append-only**. Never UPDATE or DELETE rows from it — it is the audit trail we'd hand to a regulator or in court.

### Compliance routing — silent application of state law

`packages/shared/src/compliance.ts::resolveCompliance(state, depositCents)` returns the fee model. Currently:

- **MA** → $25 flat fee, deposit held in MA-licensed account, interest to tenant (M.G.L. c.186 §15B).
- **MI** → $0 upfront, SubletSecure retains earned interest (MCL 554.601 et seq.).
- **STANDARD** → 1% of deposit, capped at $50.

The server **never** trusts a client-supplied `feeCents`. `POST /api/sublets` re-runs `resolveCompliance` on the lister-supplied state and writes the result. The client also calls it for the live preview so what the user sees matches what the server stores.

When adding a new state's logic: add a branch to `resolveCompliance`, add tests in `compliance.test.ts`, and add the citation to the disclosure copy. Do not encode rules anywhere outside `compliance.ts`.

### Stripe Connect — Separate Charges and Transfers

We use the **Separate Charges and Transfers** pattern, not destination charges or direct charges. Why: it lets us hold the deposit on the platform PaymentIntent during the sublet lifecycle and only create a Transfer to the lister's Connect account at release time. SubletSecure functions as a payments facilitator; funds tagged to a sublet should never be commingled into platform operating cash.

- Lister onboarding → `apps/api/src/routes/stripe-connect.ts` (Express accounts)
- Subletter funding → `POST /api/sublets/:id/fund` creates a PaymentIntent **without** `transfer_data` or `application_fee_amount`
- Release → `POST /api/sublets/:id/release` creates a `Transfer` with `destination = lister.stripe_account_id` and amount = `depositCents` (NOT the fee — the fee is platform revenue)
- Webhook → `payment_intent.succeeded` advances `DRAFT → FUNDED`. `account.updated` syncs Connect status. Always keep the webhook handler idempotent.

### Evidence Vault — what locks and unlocks funds

The move-in / move-out videos are the linchpin: an `ACTIVE` transition is gated on MOVE_IN evidence; `PENDING_RELEASE` is gated on MOVE_OUT evidence (see `apps/api/src/routes/evidence.ts::evidenceRouter.post('/confirm')` which auto-advances state).

- Uploads use **presigned URLs** — the server never proxies the video bytes. The presigner in `routes/evidence.ts::presignUpload` is currently a stub; swap to `@aws-sdk/s3-request-presigner` or `@vercel/blob` before going live.
- Videos are **SHA-256 hashed in the browser** before upload (`apps/web/src/components/EvidenceVault.tsx::sha256Hex`). The hash lands in `evidence.sha256` so we can later prove the bytes match what was captured.
- `<input capture="environment">` is mandatory on the upload control — it forces mobile browsers to open the back camera directly. Do not replace this with a generic file picker.

### Money

All money is stored in **integer cents**, never floats. Use `dollarsToCents` / `centsToDollars` in `@subletsecure/shared/money.ts`. If you find a `parseFloat` near a money value, it's almost certainly a bug.

## Conventions

- **Path imports** use the workspace package names: `@subletsecure/db`, `@subletsecure/shared`. Never reach into `../../packages/...` relative paths.
- **Drizzle schema** uses snake_case in SQL (`monthly_rent_cents`) and camelCase in TS (`monthlyRentCents`) — that mapping is set by Drizzle's column name overrides. Keep it consistent; the API speaks camelCase to the frontend.
- **Validation** lives in Zod schemas at the route boundary (`apps/api/src/routes/*`). Don't validate inside service functions; trust internal types.
- **Errors at boundaries only.** Internal code throws; routes catch and translate to HTTP. Don't try/catch every DB call.
- **Comments** explain *why*, not *what*. The state machine, compliance, and Stripe pattern files have load-bearing comments — keep them current. Don't comment obvious code.

## Things to be careful about

- The `neon-http` driver does **not** support interactive transactions. `transitionSublet` does optimistic compare-and-swap on the previous status. If you need a true transaction (e.g. complex money operations), switch that one operation to `@neondatabase/serverless`'s `Pool` + `drizzle-orm/neon-serverless` driver.
- Stripe webhook signature verification needs the **raw** request body. Hono's `c.req.text()` gives us this; do not switch to `c.req.json()` in `routes/webhooks.ts`.
- The presigner in `routes/evidence.ts` is a stub. Uploads "succeed" in dev because the frontend ignores 4xx from `example.invalid`. This must be replaced before any production traffic.
- CORS is locked to `APP_URL`. If you add a second frontend origin, update the cors() call in `apps/api/src/index.ts` rather than wildcarding.
