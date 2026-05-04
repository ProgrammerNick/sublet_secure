// Per-state compliance routing.
//
// Why this lives in shared: the same rule needs to run on the server (to set
// `feeCents` and `complianceModel` at sublet creation) AND on the client (so
// the user sees the right number before they hit "Create"). Drift between
// these two would be a trust violation.
//
//   MA — G.L. c.186 §15B requires deposits to be held in a separate, interest-
//        bearing MA bank account, with interest paid to the tenant. We charge
//        a transparent $25 flat platform fee. No revenue from the float.
//
//   MI — Truth in Renting Act (MCL 554.601 et seq.) does not mandate interest
//        passthrough. We charge $0 upfront and our compensation is the
//        interest earned during the holding period. The user sees this
//        explicitly in the disclosure copy — silent ≠ hidden.
//
//   STANDARD — fallback for states with no special rule. 1% of the deposit,
//        capped at $50. This is our "we beat 6% by 80%" headline.

export type ComplianceModel = 'MA_FLAT_FEE' | 'MI_INTEREST' | 'STANDARD';

export interface ComplianceResolution {
  model: ComplianceModel;
  feeCents: number;
  /** Plain-language description shown to the user at sublet creation. */
  disclosure: string;
  /** Statutory citation, for the legal-disclosure footer. */
  citation: string;
}

const MA_FLAT_FEE_CENTS = 2500; // $25
const STANDARD_FEE_BPS = 100; // 1%
const STANDARD_FEE_CAP_CENTS = 5000; // $50 cap

export function resolveCompliance(
  state: string,
  depositCents: number,
): ComplianceResolution {
  const code = state.trim().toUpperCase();

  if (code === 'MA') {
    return {
      model: 'MA_FLAT_FEE',
      feeCents: MA_FLAT_FEE_CENTS,
      disclosure:
        'Your deposit is held in a Massachusetts-licensed bank account in your name. ' +
        'You earn the interest. SubletSecure charges a flat $25 platform fee.',
      citation: 'M.G.L. c.186 §15B',
    };
  }

  if (code === 'MI') {
    return {
      model: 'MI_INTEREST',
      feeCents: 0,
      disclosure:
        'No upfront fee. SubletSecure earns interest on your deposit during the ' +
        'holding period as compensation. Your full deposit is returned at release.',
      citation: 'MCL 554.601 et seq.',
    };
  }

  const computed = Math.min(
    Math.round((depositCents * STANDARD_FEE_BPS) / 10000),
    STANDARD_FEE_CAP_CENTS,
  );
  return {
    model: 'STANDARD',
    feeCents: computed,
    disclosure:
      'Transparent 1% platform fee (capped at $50). ' +
      'Compare to incumbents charging 6% of your deposit.',
    citation: 'Standard transparency tier',
  };
}

/** Total amount the subletter is charged at funding time. */
export function totalChargeCents(depositCents: number, feeCents: number): number {
  return depositCents + feeCents;
}
