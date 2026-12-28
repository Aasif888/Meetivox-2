import { readFileSync } from 'node:fs';

/** Keep credentials out of errors; never let URL SSL flags replace the CA options. */
export function databaseConnection(env: NodeJS.ProcessEnv = process.env) {
  let url: URL;
  try { url = new URL(env.DATABASE_URL || ''); }
  catch { throw new Error('Database connection configuration is invalid.'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('Database protocol is invalid.');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const mode = url.searchParams.get('sslmode');
  const caFile = env.DATABASE_SSL_CA_FILE?.trim() || url.searchParams.get('sslrootcert');
  const certFile = url.searchParams.get('sslcert');
  const keyFile = url.searchParams.get('sslkey');
  const production = env.NODE_ENV === 'production';
  const tls = production || !local || Boolean(caFile || certFile || keyFile) || Boolean(mode && mode !== 'disable');
  // Retain the existing local development connection until its project CA is supplied.
  // Production and explicitly verified connections always validate the peer certificate.
  const verified = production || Boolean(caFile) || mode === 'verify-full' || mode === 'verify-ca';
  for (const key of ['sslmode', 'sslrootcert', 'sslcert', 'sslkey', 'ssl', 'uselibpqcompat']) url.searchParams.delete(key);
  const read = (file: string) => {
    try { return readFileSync(file, 'utf8'); }
    catch { throw new Error('Database TLS certificate file is unavailable.'); }
  };
  return {
    connectionString: url.toString(),
    ssl: tls ? {
      rejectUnauthorized: verified,
      ...(caFile ? { ca: read(caFile) } : {}),
      ...(certFile ? { cert: read(certFile) } : {}),
      ...(keyFile ? { key: read(keyFile) } : {}),
    } : false,
    unverifiedDevelopmentTls: tls && !verified,
  };
}
