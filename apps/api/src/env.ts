import { z } from 'zod';

const Env = z.object({
  DATABASE_URL: z.string().url(),
  STRIPE_SECRET_KEY: z.string().min(1),
  STRIPE_WEBHOOK_SECRET: z.string().min(1),
  STRIPE_PUBLISHABLE_KEY: z.string().min(1),
  APP_URL: z.string().url().default('http://localhost:5173'),
  API_URL: z.string().url().default('http://localhost:8787'),
  PORT: z.coerce.number().default(8787),
});

export type Env = z.infer<typeof Env>;

let _env: Env | null = null;
export function env(): Env {
  if (_env) return _env;
  const parsed = Env.safeParse(process.env);
  if (!parsed.success) {
    console.error('Invalid env:', parsed.error.flatten().fieldErrors);
    throw new Error('Environment validation failed. See errors above.');
  }
  _env = parsed.data;
  return _env;
}
