// Evidence Vault — move-in / move-out videos that "lock" and "unlock" funds.
//
// Storage strategy: presigned PUT URLs. The browser uploads directly to the
// blob store; the API only handles the metadata row. This keeps multi-GB
// videos off our serverless functions.
//
// This file currently uses a stub presigner — replace `presignUpload` with
// AWS SDK v3 (`@aws-sdk/s3-request-presigner`) or Vercel Blob's
// `generateUploadURL` once you've decided on a provider.

import { Hono } from 'hono';
import { eq, and } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, evidence, sublets } from '@subletsecure/db';
import { transitionSublet } from '../lib/transition.js';

export const evidenceRouter = new Hono();

const RequestUploadSchema = z.object({
  subletId: z.string().uuid(),
  uploaderId: z.string().uuid(),
  kind: z.enum(['MOVE_IN', 'MOVE_OUT']),
  contentType: z.string(),
  sizeBytes: z.number().int().positive(),
});

evidenceRouter.post('/request-upload', async (c) => {
  const parsed = RequestUploadSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
  const body = parsed.data;

  const db = getDb();
  const [sublet] = await db.select().from(sublets).where(eq(sublets.id, body.subletId));
  if (!sublet) return c.json({ error: 'sublet not found' }, 404);

  // Gate: MOVE_IN only valid in FUNDED, MOVE_OUT only valid in ACTIVE.
  if (body.kind === 'MOVE_IN' && sublet.status !== 'FUNDED') {
    return c.json({ error: 'MOVE_IN evidence only accepted while FUNDED' }, 409);
  }
  if (body.kind === 'MOVE_OUT' && sublet.status !== 'ACTIVE') {
    return c.json({ error: 'MOVE_OUT evidence only accepted while ACTIVE' }, 409);
  }

  const storageKey = `evidence/${sublet.id}/${body.kind.toLowerCase()}/${crypto.randomUUID()}`;
  const presigned = await presignUpload(storageKey, body.contentType);

  const [row] = await db
    .insert(evidence)
    .values({
      subletId: sublet.id,
      uploaderId: body.uploaderId,
      kind: body.kind,
      status: 'PENDING',
      storageProvider: presigned.provider,
      storageKey,
      contentType: body.contentType,
      sizeBytes: body.sizeBytes,
    })
    .returning();

  return c.json({
    evidence: row,
    upload: { url: presigned.url, method: 'PUT', headers: presigned.headers },
  });
});

const ConfirmSchema = z.object({
  evidenceId: z.string().uuid(),
  sha256: z.string().length(64),
  durationSeconds: z.number().int().positive().optional(),
});

evidenceRouter.post('/confirm', async (c) => {
  const parsed = ConfirmSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);
  const body = parsed.data;

  const db = getDb();
  const [updated] = await db
    .update(evidence)
    .set({
      status: 'UPLOADED',
      sha256: body.sha256,
      durationSeconds: body.durationSeconds ?? null,
      uploadedAt: new Date(),
    })
    .where(eq(evidence.id, body.evidenceId))
    .returning();
  if (!updated) return c.json({ error: 'evidence not found' }, 404);

  // Auto-advance the state machine when evidence is confirmed:
  //   FUNDED + MOVE_IN  -> ACTIVE
  //   ACTIVE + MOVE_OUT -> PENDING_RELEASE
  const [sublet] = await db.select().from(sublets).where(eq(sublets.id, updated.subletId));
  if (sublet) {
    if (sublet.status === 'FUNDED' && updated.kind === 'MOVE_IN') {
      await transitionSublet({
        subletId: sublet.id,
        toStatus: 'ACTIVE',
        actorId: updated.uploaderId ?? undefined,
        reason: 'MOVE_IN evidence uploaded',
        metadata: { evidenceId: updated.id },
      });
    } else if (sublet.status === 'ACTIVE' && updated.kind === 'MOVE_OUT') {
      await transitionSublet({
        subletId: sublet.id,
        toStatus: 'PENDING_RELEASE',
        actorId: updated.uploaderId ?? undefined,
        reason: 'MOVE_OUT evidence uploaded',
        metadata: { evidenceId: updated.id },
      });
    }
  }

  return c.json({ evidence: updated });
});

evidenceRouter.get('/sublet/:subletId', async (c) => {
  const db = getDb();
  const rows = await db
    .select()
    .from(evidence)
    .where(eq(evidence.subletId, c.req.param('subletId')));
  return c.json({ evidence: rows });
});

// ─── Provider stub ──────────────────────────────────────────────────────────
// Swap this for the real implementation. The shape stays identical.

interface PresignedUpload {
  provider: string;
  url: string;
  headers: Record<string, string>;
}

async function presignUpload(key: string, contentType: string): Promise<PresignedUpload> {
  // TODO: replace with @aws-sdk/s3-request-presigner OR
  //   import { put } from '@vercel/blob';
  //   const { url } = await put(key, blob, { access: 'private' });
  return {
    provider: 'stub',
    url: `https://example.invalid/upload/${encodeURIComponent(key)}`,
    headers: { 'Content-Type': contentType },
  };
}
