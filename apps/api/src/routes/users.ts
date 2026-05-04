import { Hono } from 'hono';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb, users } from '@subletsecure/db';

export const usersRouter = new Hono();

const CreateUserSchema = z.object({
  email: z.string().email(),
  name: z.string().min(1).max(200).optional(),
  phone: z.string().max(20).optional(),
  role: z.enum(['LISTER', 'SUBLETTER', 'BOTH']).default('BOTH'),
});

usersRouter.post('/', async (c) => {
  const parsed = CreateUserSchema.safeParse(await c.req.json());
  if (!parsed.success) return c.json({ error: parsed.error.flatten() }, 400);

  const db = getDb();
  const [created] = await db
    .insert(users)
    .values({ ...parsed.data, name: parsed.data.name ?? null, phone: parsed.data.phone ?? null })
    .onConflictDoUpdate({
      target: users.email,
      set: { name: parsed.data.name ?? null, updatedAt: new Date() },
    })
    .returning();

  return c.json({ user: created }, 201);
});

usersRouter.get('/:id', async (c) => {
  const db = getDb();
  const [row] = await db.select().from(users).where(eq(users.id, c.req.param('id')));
  if (!row) return c.json({ error: 'not found' }, 404);
  return c.json({ user: row });
});
