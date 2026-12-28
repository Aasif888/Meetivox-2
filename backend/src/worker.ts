import 'reflect-metadata';
import 'dotenv/config';
import { config } from 'dotenv';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { enableDedicatedWorker } from './common/background-timer';

config({ path: '.env.clerk.local' });

async function bootstrap() {
  if (!process.env.DATABASE_URL || process.env.MEETIVOX_BACKGROUND_JOBS === 'false') {
    throw new Error('Worker configuration is incomplete.');
  }
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== 'production') {
    throw new Error('Use isolated data and a separate worker outside Vercel preview environments.');
  }
  enableDedicatedWorker();
  // Reuse existing providers and persisted queues without exposing HTTP.
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  app.enableShutdownHooks(['SIGINT', 'SIGTERM']);
  console.log('Meetivox background worker started.');
}

void bootstrap().catch(() => {
  console.error('Worker startup failed. Check database configuration and worker environment.');
  process.exitCode = 1;
});
