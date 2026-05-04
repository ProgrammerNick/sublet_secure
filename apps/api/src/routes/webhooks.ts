// Stripe webhook endpoint. The raw body MUST be preserved for signature
// verification — Hono's c.req.raw gives us the underlying Request object,
// from which we can read text() without it being json-parsed.

import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import type Stripe from 'stripe';
import { getDb, sublets, transactions, users } from '@subletsecure/db';
import { stripe } from '../lib/stripe.js';
import { transitionSublet } from '../lib/transition.js';
import { env } from '../env.js';

export const webhooksRouter = new Hono();

webhooksRouter.post('/stripe', async (c) => {
  const sig = c.req.header('stripe-signature');
  if (!sig) return c.json({ error: 'missing signature' }, 400);

  const raw = await c.req.text();
  let event: Stripe.Event;
  try {
    event = stripe().webhooks.constructEvent(raw, sig, env().STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.error('Stripe signature verification failed', err);
    return c.json({ error: 'invalid signature' }, 400);
  }

  const db = getDb();

  switch (event.type) {
    case 'payment_intent.succeeded': {
      const pi = event.data.object as Stripe.PaymentIntent;
      const subletId = pi.metadata.sublet_id;
      if (!subletId) break;

      await db.insert(transactions).values({
        subletId,
        kind: 'CHARGE',
        stripeObjectId: pi.id,
        amountCents: pi.amount_received,
        currency: pi.currency,
        status: pi.status,
        metadata: pi.metadata,
      });

      await transitionSublet({
        subletId,
        toStatus: 'FUNDED',
        reason: 'payment_intent.succeeded',
        metadata: { paymentIntentId: pi.id },
      });
      break;
    }

    case 'transfer.created': {
      const t = event.data.object as Stripe.Transfer;
      const subletId = t.metadata?.sublet_id;
      if (!subletId) break;
      await db.insert(transactions).values({
        subletId,
        kind: 'TRANSFER',
        stripeObjectId: t.id,
        amountCents: t.amount,
        currency: t.currency,
        status: 'created',
        metadata: t.metadata ?? {},
      });
      break;
    }

    case 'account.updated': {
      const acct = event.data.object as Stripe.Account;
      await db
        .update(users)
        .set({
          stripeAccountStatus: acct.payouts_enabled
            ? 'verified'
            : acct.details_submitted
              ? 'pending_review'
              : 'incomplete',
          updatedAt: new Date(),
        })
        .where(eq(users.stripeAccountId, acct.id));
      break;
    }

    default:
      // Acknowledge anyway — Stripe retries on non-2xx.
      break;
  }

  return c.json({ received: true });
});
