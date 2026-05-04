// Sublet state machine — single source of truth for what transitions are legal.
//
//   DRAFT ──fund──▶ FUNDED ──move-in evidence──▶ ACTIVE ──end of term──▶ PENDING_RELEASE
//                     │                              │                          │
//                     │                              ▼                          ▼
//                     └──────────── DISPUTED ◀───────┴──────────────────── RELEASED (terminal)
//
// Legality is checked at the API layer; the DB enum allows any value, so this
// guard is what stops illegal jumps. Always wrap a write with `assertTransition`.

export type SubletStatus =
  | 'DRAFT'
  | 'FUNDED'
  | 'ACTIVE'
  | 'PENDING_RELEASE'
  | 'RELEASED'
  | 'DISPUTED';

export const SUBLET_STATUSES: readonly SubletStatus[] = [
  'DRAFT',
  'FUNDED',
  'ACTIVE',
  'PENDING_RELEASE',
  'RELEASED',
  'DISPUTED',
] as const;

export const VALID_TRANSITIONS: Readonly<Record<SubletStatus, readonly SubletStatus[]>> = {
  DRAFT: ['FUNDED'],
  FUNDED: ['ACTIVE', 'DISPUTED'],
  ACTIVE: ['PENDING_RELEASE', 'DISPUTED'],
  PENDING_RELEASE: ['RELEASED', 'DISPUTED'],
  // Disputes resolve back into the lifecycle — usually to RELEASED, but a
  // false-alarm dispute can return funds to ACTIVE.
  DISPUTED: ['ACTIVE', 'RELEASED'],
  RELEASED: [],
};

export const TERMINAL_STATUSES: ReadonlySet<SubletStatus> = new Set(['RELEASED']);

export function canTransition(from: SubletStatus, to: SubletStatus): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}

export class IllegalTransitionError extends Error {
  constructor(
    public readonly from: SubletStatus,
    public readonly to: SubletStatus,
  ) {
    super(`Illegal sublet state transition: ${from} -> ${to}`);
    this.name = 'IllegalTransitionError';
  }
}

export function assertTransition(from: SubletStatus, to: SubletStatus): void {
  if (!canTransition(from, to)) {
    throw new IllegalTransitionError(from, to);
  }
}

// Preconditions a transition expects to be true *before* it fires. The API
// layer is responsible for verifying these — we just enumerate them here so
// there's a single place to read the rules.
export const TRANSITION_PRECONDITIONS: Partial<
  Record<`${SubletStatus}->${SubletStatus}`, readonly string[]>
> = {
  'DRAFT->FUNDED': ['stripe_payment_intent succeeded', 'subletter_id is set'],
  'FUNDED->ACTIVE': ['MOVE_IN evidence uploaded by subletter'],
  'ACTIVE->PENDING_RELEASE': ['MOVE_OUT evidence uploaded by subletter'],
  'PENDING_RELEASE->RELEASED': [
    'lister approved release OR dispute window elapsed',
    'no open dispute',
  ],
  'FUNDED->DISPUTED': ['dispute row created with reason'],
  'ACTIVE->DISPUTED': ['dispute row created with reason'],
  'PENDING_RELEASE->DISPUTED': ['dispute row created with reason'],
  'DISPUTED->RELEASED': ['dispute resolved (RESOLVED_FOR_LISTER or SPLIT)'],
  'DISPUTED->ACTIVE': ['dispute resolved (RESOLVED_FOR_SUBLETTER, term not over)'],
};
