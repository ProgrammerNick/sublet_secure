// Stripe Connect Express onboarding for listers.
//
// Flow:
//   1. POST /stripe/connect/onboard
//        - Creates an Express account if the user doesn't have one
//        - Returns an Account Link URL the user is redirected to
//   2. User completes Stripe-hosted onboarding (KYC, bank, etc.)
//   3. Stripe redirects back to APP_URL/onboarding/return
//   4. We poll /stripe/connect/status (or rely on `account.updated` webhook)
//      to confirm `details_submitted` and `payouts_enabled`.

import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, users } from '@subletsecure/db';
import { stripe } from '../lib/stripe.js';
import { env } from '../env.js';

export const stripeConnectRouter = new Hono();

const OnboardSchema = z.object({ userId: z.string().uuid() });

stripeConnectRouter.post('/onboard', async (c) => {
  const parsed = OnboardSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
  const userId = parsed.data.userId;

  const db = getDb();
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user) return c.json({ error: 'user not found' }, 404);

  let accountId = user.stripeAccountId;
  if (!accountId) {
    const account = await stripe().accounts.create({
      type: 'express',
      country: 'US',
      email: user.email,
      capabilities: {
        transfers: { requested: true },
      },
      business_type: 'individual',
      metadata: { user_id: user.id },
    });
    accountId = account.id;
    await db
      .update(users)
      .set({
        stripeAccountId: accountId,
        stripeAccountStatus: 'pending',
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));
  }

  const link = await stripe().accountLinks.create({
    account: accountId,
    refresh_url: `${env().APP_URL}/onboarding/refresh`,
    return_url: `${env().APP_URL}/onboarding/return`,
    type: 'account_onboarding',
  });

  return c.json({ url: link.url, accountId });
});

stripeConnectRouter.get('/status/:userId', async (c) => {
  const db = getDb();
  const [user] = await db.select().from(users).where(eq(users.id, c.req.param('userId')));
  if (!user) return c.json({ error: 'user not found' }, 404);
  if (!user.stripeAccountId) return c.json({ status: 'not_started' });

  const acct = await stripe().accounts.retrieve(user.stripeAccountId);
  const status = acct.payouts_enabled
    ? 'verified'
    : acct.details_submitted
      ? 'pending_review'
      : 'incomplete';

  if (status !== user.stripeAccountStatus) {
    await db
      .update(users)
      .set({ stripeAccountStatus: status, updatedAt: new Date() })
      .where(eq(users.id, user.id));
  }

  return c.json({
    status,
    detailsSubmitted: acct.details_submitted,
    payoutsEnabled: acct.payouts_enabled,
    chargesEnabled: acct.charges_enabled,
  });
});
