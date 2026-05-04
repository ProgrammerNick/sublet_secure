import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import { serve } from '@hono/node-server';
import { env } from './env.js';
import { subletsRouter } from './routes/sublets.js';
import { stripeConnectRouter } from './routes/stripe-connect.js';
import { evidenceRouter } from './routes/evidence.js';
import { webhooksRouter } from './routes/webhooks.js';
import { usersRouter } from './routes/users.js';

const app = new Hono();

app.use('*', logger());
app.use('/api/*', cors({ origin: env().APP_URL, credentials: true }));

app.get('/health', (c) => c.json({ ok: true, ts: Date.now() }));

app.route('/api/users', usersRouter);
app.route('/api/sublets', subletsRouter);
app.route('/api/stripe/connect', stripeConnectRouter);
app.route('/api/evidence', evidenceRouter);
app.route('/webhooks', webhooksRouter);

app.notFound((c) => c.json({ error: 'not found' }, 404));
app.onError((err, c) => {
  console.error('Unhandled error', err);
  return c.json({ error: err.message ?? 'internal error' }, 500);
});

const port = env().PORT;
serve({ fetch: app.fetch, port });
console.log(`SubletSecure API listening on :${port}`);

export default app;
