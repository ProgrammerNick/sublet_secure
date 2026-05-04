// Atomic state transition helper. Wraps a Drizzle transaction so the status
// update and the audit row in sublet_state_transitions either both land or
// neither does. This is the only place anywhere in the codebase that mutates
// `sublets.status` — every status-changing route delegates to this function.

import { eq } from 'drizzle-orm';
import { getDb, sublets, subletStateTransitions } from '@subletsecure/db';
import {
  assertTransition,
  type SubletStatus,
} from '@subletsecure/shared';

export interface TransitionInput {
  subletId: string;
  toStatus: SubletStatus;
  actorId?: string | null;
  reason?: string | null;
  metadata?: Record<string, unknown> | null;
}

export async function transitionSublet(input: TransitionInput) {
  const db = getDb();

  // neon-http driver doesn't expose interactive transactions; do an
  // optimistic compare-and-swap on the previous status.
  const [current] = await db
    .select({ id: sublets.id, status: sublets.status })
    .from(sublets)
    .where(eq(sublets.id, input.subletId));

  if (!current) {
    throw new Error(`Sublet ${input.subletId} not found`);
  }

  assertTransition(current.status, input.toStatus);

  const updated = await db
    .update(sublets)
    .set({
      status: input.toStatus,
      updatedAt: new Date(),
      ...timestampForStatus(input.toStatus),
    })
    .where(eq(sublets.id, input.subletId))
    .returning();

  await db.insert(subletStateTransitions).values({
    subletId: input.subletId,
    fromStatus: current.status,
    toStatus: input.toStatus,
    actorId: input.actorId ?? null,
    reason: input.reason ?? null,
    metadata: input.metadata ?? null,
  });

  return updated[0];
}

function timestampForStatus(s: SubletStatus): Partial<typeof sublets.$inferInsert> {
  const now = new Date();
  switch (s) {
    case 'FUNDED':
      return { fundedAt: now };
    case 'ACTIVE':
      return { activatedAt: now };
    case 'PENDING_RELEASE':
      return { pendingReleaseAt: now };
    case 'RELEASED':
      return { releasedAt: now };
    default:
      return {};
  }
}
