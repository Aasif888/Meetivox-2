const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const ts = require('typescript');
let session = { userId: 'test-host', getToken: async () => 'test-session-token' };
const forwarded = [];
let upstreamStatus = 200;
const scope = {
  exports: {}, Request, Response, URL, URLSearchParams, AbortSignal,
  require(name) {
    if (name === '@clerk/nextjs/server') return { auth: async () => session };
    if (name === '@/lib/backend-url') return { backendApiBaseUrl: () => 'https://backend.test/api' };
    throw new Error(`Unexpected module: ${name}`);
  },
  fetch: async (url, init) => {
    forwarded.push({ url, ...init });
    return Response.json(upstreamStatus === 200 ? { recapAudience: 'JOINED', allowDownloads: false } : { message: 'Not its host.' }, { status: upstreamStatus });
  },
};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/app/api/recordings/[[...path]]/route.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, scope);
const route = ['meetings', '11111111-1111-4111-8111-111111111111', 'sharing'];
const input = JSON.stringify({ recapAudience: 'JOINED', allowDownloads: false });
async function request(method = 'GET', body, origin = 'https://meetivox.test', routePath = route) {
  return scope.exports[method](new Request(`https://meetivox.test/api/recordings/${routePath.join('/')}`, {
    method, headers: { origin, 'Content-Type': 'application/json' }, ...(body !== undefined ? { body } : {}),
  }), { params: Promise.resolve({ path: routePath }) });
}
async function main() {
  const read = await request();
  assert.equal(read.status, 200);
  assert.equal(read.headers.get('cache-control'), 'private, no-store');
  const save = await request('POST', input);
  assert.equal(save.status, 200);
  assert.equal(forwarded.length, 2);
  assert.equal(forwarded[1].body, input);
  assert.equal(forwarded[1].headers.Authorization, 'Bearer test-session-token');
  assert.equal(forwarded[1].cache, 'no-store');
  assert.equal(forwarded[1].url, 'https://backend.test/api/recordings/' + route.join('/') + '?');
  console.log('PASS sharing reads and writes forward the authenticated session without caching');

  assert.equal((await request('POST', input, 'https://other.test')).status, 403);
  assert.equal((await request('POST', input, '')).status, 403);
  assert.equal((await request('POST', '{bad')).status, 400);
  assert.equal((await request('POST', JSON.stringify({ value: 'x'.repeat(1025) }))).status, 413);
  assert.equal((await request('DELETE')).status, 404);
  assert.equal((await request('GET', undefined, undefined, ['meetings', 'invalid', 'sharing'])).status, 404);
  session = { userId: null };
  assert.equal((await request()).status, 401);
  session = { userId: 'test-host', getToken: async () => null };
  assert.equal((await request('POST', input)).status, 401);
  assert.equal(forwarded.length, 2);
  console.log('PASS unsigned sessions, cross-origin writes, invalid paths and invalid bodies never reach the backend');

  session = { userId: 'test-participant', getToken: async () => 'test-participant-token' };
  upstreamStatus = 403;
  assert.equal((await request('POST', input)).status, 403);
  assert.equal(forwarded.length, 3);
  console.log('PASS backend permission denial is preserved');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
