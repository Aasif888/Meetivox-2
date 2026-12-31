import 'reflect-metadata';
import 'dotenv/config';
import { config } from 'dotenv';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter, NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';

// A separate CLI-managed file keeps existing backend settings intact.
config({ path: '.env.clerk.local' });

async function bootstrap() {
  const port = Number(process.env.PORT || 4000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be an integer between 1 and 65535.');
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule, new ExpressAdapter(), { rawBody: true });
  // LiveKit signs the original bytes and sends application/webhook+json.
  app.useBodyParser('json', { type: ['application/json', 'application/webhook+json'], limit: '1mb' });
  app.setGlobalPrefix('api');
  // Only explicitly configured proxy networks may supply the client address.
  const trustedProxies = process.env.TRUSTED_PROXY_CIDRS?.split(',').map(v=>v.trim()).filter(Boolean);
  if (trustedProxies?.length) app.set('trust proxy', trustedProxies);
  // CORS allows our browser frontend to call this separate API origin.
  // It does not replace authentication or invitation checks.
  app.enableCors({
    origin: process.env.FRONTEND_ORIGIN || 'http://localhost:3000',
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
    allowedHeaders: ['Authorization', 'Content-Type'],
  });
  app.enableShutdownHooks();
  // Local development only. Authentication does not initialize a database.
  try {
    await app.listen(port, process.env.HOST || '127.0.0.1');
  } catch (error) {
    // A failed second launch must not leave its background workers or database
    // pool running alongside the API that already owns the port.
    await app.close();
    throw error;
  }
}

void bootstrap().catch(() => {
  // Avoid logging raw provider errors, credentials or transcript text.
  console.error('API startup failed. Check PORT and whether it is already in use.');
  process.exitCode = 1;
});
