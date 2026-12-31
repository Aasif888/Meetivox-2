const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
function load(file, env = {}) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const scope = { exports: {}, URL, URLSearchParams, Blob, TextEncoder, process: { env },
    require(name) { if (name !== 'server-only') throw Error(`Unexpected dependency: ${name}`); } };
  vm.runInNewContext(code, scope);
  return scope.exports;
}
const origin = 'https://meetivox.example';
const id = '45ace7fa-e9f7-4ab4-962f-8f195e779f39';
const { publicOrigin } = load('src/lib/public-origin.ts', { NODE_ENV: 'production', VERCEL: '1', FRONTEND_ORIGIN: origin, VERCEL_PROJECT_PRODUCTION_URL: 'fallback.example' });
assert.equal(publicOrigin(), origin);
assert.equal(load('src/lib/public-origin.ts', { NODE_ENV: 'production', VERCEL: '1', FRONTEND_ORIGIN: 'http://localhost:3000', VERCEL_PROJECT_PRODUCTION_URL: 'fallback.example' }).publicOrigin(), 'https://fallback.example');
assert.equal(load('src/lib/public-origin.ts', { NODE_ENV: 'development', VERCEL: '0', FRONTEND_ORIGIN: origin }).publicOrigin(), undefined);
for (const invalid of ['https://user:password@example.com', 'https://example.com/path', 'https://example.com/?key=value', 'https://example.com/#fragment', 'https://localhost', 'http://example.com']) {
  assert.equal(load('src/lib/public-origin.ts', { NODE_ENV: 'production', FRONTEND_ORIGIN: invalid }).publicOrigin(), undefined);
}
console.log('PASS public-domain precedence, deployment fallback, local development and invalid configuration');

const { meetingPath, meetingSharePath, validMeetingId } = load('src/lib/meeting-api.ts');
const { parseMeetingIdentifier } = load('src/lib/dashboard-api.ts');
assert.ok(validMeetingId(id));
for (const input of [id, origin + meetingSharePath(id), origin + meetingPath(id), origin + meetingSharePath(id) + '/?source=email#invite']) {
  assert.equal(parseMeetingIdentifier(input), id);
}
for (const invalid of ['https://example.com/dashboard', 'https://example.com/meeting/' + id + '/notes', 'https://user:password@example.com/meet/' + id, 'javascript:alert(1)', 'https://example.com/meet/%2Fbad']) {
  assert.throws(() => parseMeetingIdentifier(invalid));
}
assert.equal(new URL(meetingSharePath(id), publicOrigin()).href, origin + '/meet/' + id);
console.log('PASS short and legacy meeting links round-trip through the join form; unrelated URLs are rejected');

const { safeAuthReturn } = load('src/lib/auth-routing.ts');
for (const destination of ['/recordings', '/webinars', '/meetings', '/analytics#storage', '/recaps', meetingPath(id), meetingSharePath(id), meetingPath(id) + '/notes']) {
  for (const value of [destination, origin + destination]) assert.equal(safeAuthReturn(value, origin), destination);
  const query = new URLSearchParams({ redirect_url: destination }).toString();
  assert.equal(safeAuthReturn(new URL('/sign-in?' + query, origin).searchParams.get('redirect_url'), origin), destination);
}
for (const invalid of ['https://other.example/meet/' + id, '//other.example', '/\\other.example', '/%2f%2fother.example', '/sign-in?redirect_url=/sign-in', '/sign-up', 'javascript:alert(1)']) {
  assert.equal(safeAuthReturn(invalid, origin), '/dashboard');
}
console.log('PASS sign-in destinations preserve meetings, notes and workspace routes without external redirects or auth loops');

(async () => {
  const { eventPageUrl, calendarFile } = load('src/components/webinars/webinar-calendar.ts');
  const webinar = { id, slug: 'electronics-session', title: 'Design, discuss; decide', description: 'A discussion\nwith questions', scheduledAt: '2027-01-02T10:30:00Z', durationMinutes: 45, status: 'SCHEDULED' };
  for (const site of [origin, 'http://localhost:3000']) {
    const url = eventPageUrl(webinar, site);
    assert.equal(url, site + '/webinar/electronics-session');
    const calendar = (await calendarFile(webinar, site).text()).replace(/\r\n /g, '');
    assert.ok(calendar.includes('URL:' + url + '\r\n'));
    assert.ok(calendar.includes('DTSTART:20270102T103000Z\r\n'));
    assert.ok(calendar.includes('DTEND:20270102T111500Z\r\n'));
    assert.ok(!calendar.includes('#tk='));
  }
  assert.equal(new URL(eventPageUrl({ slug: 'space / ? #' }, origin)).pathname, '/webinar/space%20%2F%20%3F%20%23');
  console.log('PASS webinar sharing and calendar URLs use the supplied public domain, encode the slug and contain no private access token');
})().catch(error => { console.error(error); process.exitCode = 1; });
