import Stripe from 'stripe';
import { env } from '../env.js';

let _stripe: Stripe | null = null;
export function stripe(): Stripe {
  if (_stripe) return _stripe;
  _stripe = new Stripe(env().STRIPE_SECRET_KEY, {
    apiVersion: '2025-02-24.acacia',
    typescript: true,
  });
  return _stripe;
}
