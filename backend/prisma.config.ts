import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // No default credentials and no connection at API startup.
  // CLI database operations require a real URL; validation/generation need no database.
  datasource: { url: process.env.DATABASE_URL || '' },
});
