# SubletSecure

Trust layer for student sublets. We hold the deposit, you hold the receipts.

**Mission:** Kill the 6% fee model. A security deposit is a tenant's asset, not a landlord's revenue stream.

## What's different

| | Ohana / Incumbents | SubletSecure |
|---|---|---|
| Fee | 6% of deposit | $25 flat (MA) / 0% (MI) / 1% (other) |
| Custody | Platform "holds" funds | Stripe Connect — funds never touch our balance |
| Disputes | He-said-she-said | Move-in & move-out video evidence vault |
| State law | Generic | Per-state compliance routing (MA G.L. c.186 §15B, MI Truth in Renting) |

## Stack

- **Frontend:** React 18 + TypeScript + Vite (`apps/web`)
- **API:** Hono on Node, deployable to Vercel (`apps/api`)
- **DB:** Neon Postgres + Drizzle ORM (`packages/db`)
- **Shared logic:** State machine + compliance routing (`packages/shared`)
- **Payments:** Stripe Connect Express, Separate Charges and Transfers

## Sublet state machine

```
DRAFT ──fund──▶ FUNDED ──tenant moves in──▶ ACTIVE ──lease ends──▶ PENDING_RELEASE ──▶ RELEASED
                  │                            │                         │
                  └────────── DISPUTED ◀───────┴─────────────────────────┘
```

Funds can only release when (a) move-out evidence is uploaded and (b) the lister approves OR the dispute window elapses.

## Quick start

```bash
cp .env.example .env       # fill in DATABASE_URL + Stripe test keys
npm install
npm run db:generate        # generate Drizzle migrations
npm run db:migrate         # apply to Neon
npm run dev                # web on :5173, api on :8787
```

## Repo layout

```
apps/
  web/        React + Vite frontend
  api/        Hono server (sublets, stripe, evidence routes)
packages/
  db/         Drizzle schema, client, migrations
  shared/     State machine, compliance utility, shared types
```

See `CLAUDE.md` for engineering conventions and architectural rules.
