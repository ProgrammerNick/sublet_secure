import {
  pgTable,
  pgEnum,
  uuid,
  varchar,
  text,
  timestamp,
  integer,
  jsonb,
  index,
} from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';

// ─── Enums ──────────────────────────────────────────────────────────────────

export const subletStatusEnum = pgEnum('sublet_status', [
  'DRAFT',
  'FUNDED',
  'ACTIVE',
  'PENDING_RELEASE',
  'RELEASED',
  'DISPUTED',
]);

export const complianceModelEnum = pgEnum('compliance_model', [
  'MA_FLAT_FEE',
  'MI_INTEREST',
  'STANDARD',
]);

export const userRoleEnum = pgEnum('user_role', ['LISTER', 'SUBLETTER', 'BOTH']);

export const evidenceKindEnum = pgEnum('evidence_kind', ['MOVE_IN', 'MOVE_OUT']);

export const evidenceStatusEnum = pgEnum('evidence_status', [
  'PENDING',
  'UPLOADED',
  'VERIFIED',
  'REJECTED',
]);

export const transactionKindEnum = pgEnum('transaction_kind', [
  'CHARGE',         // Subletter funds escrow
  'TRANSFER',       // Release to lister via Stripe Connect
  'REFUND',         // Return to subletter
  'FEE',            // Platform fee (MA flat fee)
]);

export const disputeStatusEnum = pgEnum('dispute_status', [
  'OPEN',
  'EVIDENCE_REQUESTED',
  'RESOLVED_FOR_LISTER',
  'RESOLVED_FOR_SUBLETTER',
  'SPLIT',
  'CLOSED',
]);

// ─── Tables ─────────────────────────────────────────────────────────────────

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: varchar('email', { length: 320 }).notNull().unique(),
    name: varchar('name', { length: 200 }),
    phone: varchar('phone', { length: 20 }),
    role: userRoleEnum('role').default('BOTH').notNull(),

    // Stripe
    stripeCustomerId: varchar('stripe_customer_id', { length: 255 }),
    stripeAccountId: varchar('stripe_account_id', { length: 255 }), // Connect Express
    stripeAccountStatus: varchar('stripe_account_status', { length: 50 }), // pending|verified|restricted

    kycVerifiedAt: timestamp('kyc_verified_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    emailIdx: index('users_email_idx').on(t.email),
    stripeAccountIdx: index('users_stripe_account_idx').on(t.stripeAccountId),
  }),
);

export const sublets = pgTable(
  'sublets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    listerId: uuid('lister_id')
      .references(() => users.id, { onDelete: 'restrict' })
      .notNull(),
    subletterId: uuid('subletter_id').references(() => users.id, { onDelete: 'set null' }),

    // Property
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description'),
    addressLine1: varchar('address_line1', { length: 255 }).notNull(),
    addressLine2: varchar('address_line2', { length: 255 }),
    city: varchar('city', { length: 100 }).notNull(),
    state: varchar('state', { length: 2 }).notNull(), // ISO 3166-2 US (drives compliance)
    postalCode: varchar('postal_code', { length: 10 }).notNull(),

    // Money — store in integer cents, never float
    monthlyRentCents: integer('monthly_rent_cents').notNull(),
    depositCents: integer('deposit_cents').notNull(),
    feeCents: integer('fee_cents').notNull(),
    complianceModel: complianceModelEnum('compliance_model').notNull(),

    // Period
    startDate: timestamp('start_date', { withTimezone: true }).notNull(),
    endDate: timestamp('end_date', { withTimezone: true }).notNull(),

    // State machine
    status: subletStatusEnum('status').default('DRAFT').notNull(),

    // Stripe — Separate Charges and Transfers means we hold the PaymentIntent
    // on the platform account, then create a Transfer to the lister's Connect
    // account at release time. We never settle into a SubletSecure bank balance.
    stripePaymentIntentId: varchar('stripe_payment_intent_id', { length: 255 }),
    stripeTransferId: varchar('stripe_transfer_id', { length: 255 }),

    fundedAt: timestamp('funded_at', { withTimezone: true }),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
    pendingReleaseAt: timestamp('pending_release_at', { withTimezone: true }),
    releasedAt: timestamp('released_at', { withTimezone: true }),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    listerIdx: index('sublets_lister_idx').on(t.listerId),
    subletterIdx: index('sublets_subletter_idx').on(t.subletterId),
    statusIdx: index('sublets_status_idx').on(t.status),
    stateIdx: index('sublets_state_idx').on(t.state),
  }),
);

// Append-only audit log of every status transition. Never UPDATE/DELETE this table.
export const subletStateTransitions = pgTable(
  'sublet_state_transitions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    subletId: uuid('sublet_id')
      .references(() => sublets.id, { onDelete: 'cascade' })
      .notNull(),
    fromStatus: subletStatusEnum('from_status'), // null on initial DRAFT creation
    toStatus: subletStatusEnum('to_status').notNull(),
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'set null' }),
    reason: text('reason'),
    metadata: jsonb('metadata'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    subletIdx: index('sst_sublet_idx').on(t.subletId),
  }),
);

export const evidence = pgTable(
  'evidence',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    subletId: uuid('sublet_id')
      .references(() => sublets.id, { onDelete: 'cascade' })
      .notNull(),
    uploaderId: uuid('uploader_id')
      .references(() => users.id, { onDelete: 'set null' }),
    kind: evidenceKindEnum('kind').notNull(),
    status: evidenceStatusEnum('status').default('PENDING').notNull(),

    // Storage — presigned upload to S3 / Vercel Blob, we only keep the key
    storageProvider: varchar('storage_provider', { length: 32 }).notNull(),
    storageKey: varchar('storage_key', { length: 500 }).notNull(),
    contentType: varchar('content_type', { length: 100 }),
    durationSeconds: integer('duration_seconds'),
    sizeBytes: integer('size_bytes'),

    // Tamper signal — hash captured client-side at upload time
    sha256: varchar('sha256', { length: 64 }),

    capturedAt: timestamp('captured_at', { withTimezone: true }),
    uploadedAt: timestamp('uploaded_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    subletKindIdx: index('evidence_sublet_kind_idx').on(t.subletId, t.kind),
  }),
);

export const transactions = pgTable(
  'transactions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    subletId: uuid('sublet_id')
      .references(() => sublets.id, { onDelete: 'restrict' })
      .notNull(),
    kind: transactionKindEnum('kind').notNull(),
    stripeObjectId: varchar('stripe_object_id', { length: 255 }).notNull(),
    amountCents: integer('amount_cents').notNull(),
    currency: varchar('currency', { length: 3 }).default('usd').notNull(),
    status: varchar('status', { length: 50 }).notNull(),
    metadata: jsonb('metadata'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    subletIdx: index('tx_sublet_idx').on(t.subletId),
    stripeIdx: index('tx_stripe_idx').on(t.stripeObjectId),
  }),
);

export const disputes = pgTable(
  'disputes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    subletId: uuid('sublet_id')
      .references(() => sublets.id, { onDelete: 'cascade' })
      .notNull()
      .unique(), // one open dispute per sublet
    raisedById: uuid('raised_by_id').references(() => users.id).notNull(),
    status: disputeStatusEnum('status').default('OPEN').notNull(),
    amountDisputedCents: integer('amount_disputed_cents'),
    reason: text('reason').notNull(),
    resolution: text('resolution'),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
);

// ─── Relations ──────────────────────────────────────────────────────────────

export const usersRelations = relations(users, ({ many }) => ({
  listedSublets: many(sublets, { relationName: 'lister' }),
  subletSublets: many(sublets, { relationName: 'subletter' }),
}));

export const subletsRelations = relations(sublets, ({ one, many }) => ({
  lister: one(users, {
    fields: [sublets.listerId],
    references: [users.id],
    relationName: 'lister',
  }),
  subletter: one(users, {
    fields: [sublets.subletterId],
    references: [users.id],
    relationName: 'subletter',
  }),
  transitions: many(subletStateTransitions),
  evidence: many(evidence),
  transactions: many(transactions),
  dispute: one(disputes),
}));

export const evidenceRelations = relations(evidence, ({ one }) => ({
  sublet: one(sublets, { fields: [evidence.subletId], references: [sublets.id] }),
  uploader: one(users, { fields: [evidence.uploaderId], references: [users.id] }),
}));

export const transactionsRelations = relations(transactions, ({ one }) => ({
  sublet: one(sublets, { fields: [transactions.subletId], references: [sublets.id] }),
}));

export const disputesRelations = relations(disputes, ({ one }) => ({
  sublet: one(sublets, { fields: [disputes.subletId], references: [sublets.id] }),
  raisedBy: one(users, { fields: [disputes.raisedById], references: [users.id] }),
}));

// ─── Inferred types ─────────────────────────────────────────────────────────

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Sublet = typeof sublets.$inferSelect;
export type NewSublet = typeof sublets.$inferInsert;
export type Evidence = typeof evidence.$inferSelect;
export type NewEvidence = typeof evidence.$inferInsert;
export type Transaction = typeof transactions.$inferSelect;
export type Dispute = typeof disputes.$inferSelect;
