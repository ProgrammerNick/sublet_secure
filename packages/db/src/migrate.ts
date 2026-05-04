// Run with: npm run db:migrate
// Applies generated SQL migrations under ./drizzle to the Neon DB.
import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { migrate } from 'drizzle-orm/neon-http/migrator';

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL not set');
  const sql = neon(url);
  const db = drizzle(sql);
  await migrate(db, { migrationsFolder: './drizzle' });
  console.log('migrations applied');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
