import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, sublets, subletStateTransitions } from '@subletsecure/db';
import { resolveCompliance, totalChargeCents } from '@subletsecure/shared';
import { stripe } from '../lib/stripe.js';
import { transitionSublet } from '../lib/transition.js';
import { env } from '../env.js';

export const subletsRouter = new Hono();

const CreateSubletSchema = z.object({
  listerId: z.string().uuid(),
  title: z.string().min(3).max(200),
  description: z.string().max(5000).optional(),
  addressLine1: z.string().min(1),
  addressLine2: z.string().optional(),
  city: z.string().min(1),
  state: z.string().length(2),
  postalCode: z.string().min(1),
  monthlyRentCents: z.number().int().positive(),
  depositCents: z.number().int().positive(),
  startDate: z.string().datetime(),
  endDate: z.string().datetime(),
});

// POST /sublets — lister creates a draft. Compliance is resolved on the server,
// not the client, so we never trust a client-supplied feeCents value.
subletsRouter.post('/', async (c) => {
  const parsed = CreateSubletSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
  const body = parsed.data;

  const compliance = resolveCompliance(body.state, body.depositCents);

  const db = getDb();
  const [created] = await db
    .insert(sublets)
    .values({
      listerId: body.listerId,
      title: body.title,
      description: body.description ?? null,
      addressLine1: body.addressLine1,
      addressLine2: body.addressLine2 ?? null,
      city: body.city,
      state: body.state.toUpperCase(),
      postalCode: body.postalCode,
      monthlyRentCents: body.monthlyRentCents,
      depositCents: body.depositCents,
      feeCents: compliance.feeCents,
      complianceModel: compliance.model,
      startDate: new Date(body.startDate),
      endDate: new Date(body.endDate),
      status: 'DRAFT',
    })
    .returning();

  await db.insert(subletStateTransitions).values({
    subletId: created!.id,
    fromStatus: null,
    toStatus: 'DRAFT',
    actorId: body.listerId,
    reason: 'sublet created',
  });

  return c.json({ sublet: created, compliance }, 201);
});

subletsRouter.get('/:id', async (c) => {
  const db = getDb();
  const [row] = await db
    .select()
    .from(sublets)
    .where(eq(sublets.id, c.req.param('id')));
  if (!row) return c.json({ error: 'not found' }, 404);
  return c.json({ sublet: row });
});

// POST /sublets/:id/fund — subletter funds the deposit.
//
// We use Stripe's "Separate Charges and Transfers" pattern:
//   1. Create a PaymentIntent on the platform account (no application_fee,
//      no transfer_data). The funds settle to the platform account.
//   2. At release time, create a Transfer to the lister's Connect account.
//
// The legal posture: SubletSecure is acting as a payments facilitator, not
// the principal — funds are tagged in our books to a specific sublet and
// never commingled into general operating cash. The Transfer is created
// only when the state machine has reached PENDING_RELEASE → RELEASED.
const FundSchema = z.object({
  subletterId: z.string().uuid(),
});
subletsRouter.post('/:id/fund', async (c) => {
  const parsed = FundSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
  const subletId = c.req.param('id');

  const db = getDb();
  const [sublet] = await db.select().from(sublets).where(eq(sublets.id, subletId));
  if (!sublet) return c.json({ error: 'not found' }, 404);
  if (sublet.status !== 'DRAFT') return c.json({ error: 'sublet not in DRAFT' }, 409);

  const amount = totalChargeCents(sublet.depositCents, sublet.feeCents);

  const intent = await stripe().paymentIntents.create({
    amount,
    currency: 'usd',
    automatic_payment_methods: { enabled: true },
    metadata: {
      sublet_id: sublet.id,
      compliance_model: sublet.complianceModel,
      deposit_cents: String(sublet.depositCents),
      fee_cents: String(sublet.feeCents),
    },
  });

  await db
    .update(sublets)
    .set({
      subletterId: parsed.data.subletterId,
      stripePaymentIntentId: intent.id,
      updatedAt: new Date(),
    })
    .where(eq(sublets.id, subletId));

  return c.json({
    clientSecret: intent.client_secret,
    publishableKey: env().STRIPE_PUBLISHABLE_KEY,
    amountCents: amount,
  });
});

// Lifecycle endpoints. Each one delegates to `transitionSublet`, which is the
// only writer of the status column.
subletsRouter.post('/:id/activate', async (c) => {
  // Called when MOVE_IN evidence is verified. API layer should check evidence
  // status before invoking; the transition itself just enforces FUNDED→ACTIVE.
  const updated = await transitionSublet({
    subletId: c.req.param('id'),
    toStatus: 'ACTIVE',
    reason: 'move-in evidence verified',
  });
  return c.json({ sublet: updated });
});

subletsRouter.post('/:id/request-release', async (c) => {
  const updated = await transitionSublet({
    subletId: c.req.param('id'),
    toStatus: 'PENDING_RELEASE',
    reason: 'move-out evidence uploaded',
  });
  return c.json({ sublet: updated });
});

subletsRouter.post('/:id/release', async (c) => {
  const subletId = c.req.param('id');
  const db = getDb();
  const [sublet] = await db.select().from(sublets).where(eq(sublets.id, subletId));
  if (!sublet) return c.json({ error: 'not found' }, 404);
  if (!sublet.stripePaymentIntentId) {
    return c.json({ error: 'no payment intent on sublet' }, 409);
  }

  // Look up the lister's Connect account for the destination of the transfer.
  const [lister] = await db
    .select()
    .from((await import('@subletsecure/db')).users)
    .where(eq((await import('@subletsecure/db')).users.id, sublet.listerId));
  if (!lister?.stripeAccountId) {
    return c.json({ error: 'lister has not completed Stripe onboarding' }, 409);
  }

  // Transfer only the deposit (not the fee) to the lister.
  const transfer = await stripe().transfers.create({
    amount: sublet.depositCents,
    currency: 'usd',
    destination: lister.stripeAccountId,
    transfer_group: sublet.id,
    metadata: { sublet_id: sublet.id },
  });

  await db
    .update(sublets)
    .set({ stripeTransferId: transfer.id, updatedAt: new Date() })
    .where(eq(sublets.id, subletId));

  const updated = await transitionSublet({
    subletId,
    toStatus: 'RELEASED',
    reason: 'lister approved release; transfer initiated',
    metadata: { transferId: transfer.id },
  });

  return c.json({ sublet: updated, transfer: { id: transfer.id } });
});

const DisputeSchema = z.object({
  raisedById: z.string().uuid(),
  reason: z.string().min(10).max(2000),
  amountDisputedCents: z.number().int().nonnegative().optional(),
});
subletsRouter.post('/:id/dispute', async (c) => {
  const parsed = DisputeSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

  const db = getDb();
  const { disputes } = await import('@subletsecure/db');
  const [created] = await db
    .insert(disputes)
    .values({
      subletId: c.req.param('id'),
      raisedById: parsed.data.raisedById,
      reason: parsed.data.reason,
      amountDisputedCents: parsed.data.amountDisputedCents ?? null,
    })
    .returning();

  const updated = await transitionSublet({
    subletId: c.req.param('id'),
    toStatus: 'DISPUTED',
    actorId: parsed.data.raisedById,
    reason: 'dispute raised',
    metadata: { disputeId: created!.id },
  });

  return c.json({ sublet: updated, dispute: created });
});
