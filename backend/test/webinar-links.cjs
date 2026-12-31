const assert = require('node:assert/strict'), path = require('node:path');
require('ts-node').register({ transpileOnly: true, project: path.join(__dirname, '../tsconfig.json') });
const { webinarPublicOrigin, webinarAccessLink } = require('../src/webinars/webinar-links');
const original = { NODE_ENV: process.env.NODE_ENV, WEBINAR_PUBLIC_ORIGIN: process.env.WEBINAR_PUBLIC_ORIGIN };
try {
  process.env.NODE_ENV = 'production';
  process.env.WEBINAR_PUBLIC_ORIGIN = 'https://meetivox.example/';
  assert.equal(webinarPublicOrigin(), 'https://meetivox.example');
  const url = new URL(webinarAccessLink('a session/?#', 'test-only&token=+value'));
  assert.equal(url.origin, 'https://meetivox.example');
  assert.equal(url.pathname, '/webinar/a%20session%2F%3F%23/join');
  assert.equal(url.search, '');
  assert.equal(new URLSearchParams(url.hash.slice(1)).get('tk'), 'test-only&token=+value');
  console.log('PASS private access links encode the event path and keep the exact token in the fragment only');
  for (const invalid of ['', 'invalid', 'http://example.com', 'http://localhost:3000', 'https://localhost', 'https://127.0.0.1', 'https://[::1]', 'https://user:password@example.com', 'https://example.com/path', 'https://example.com/?key=value', 'https://example.com/#fragment', 'ftp://localhost']) {
    process.env.WEBINAR_PUBLIC_ORIGIN = invalid;
    assert.throws(() => webinarPublicOrigin());
    assert.throws(() => webinarAccessLink('session', 'test-only'));
  }
  console.log('PASS production email links reject invalid, local, credential-bearing and non-HTTPS website origins');
  process.env.NODE_ENV = 'development';
  process.env.WEBINAR_PUBLIC_ORIGIN = 'http://localhost:3000';
  assert.equal(webinarAccessLink('session', 'test-only'), 'http://localhost:3000/webinar/session/join#tk=test-only');
  process.env.WEBINAR_PUBLIC_ORIGIN = 'ftp://localhost';
  assert.throws(() => webinarAccessLink('session', 'test-only'));
  console.log('PASS local development keeps localhost links without allowing unsupported protocols');
} finally {
  for (const [key, value] of Object.entries(original)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
}
