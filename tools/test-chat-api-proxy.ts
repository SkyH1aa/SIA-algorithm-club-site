// No network permission: fetch and DNS are fully mocked.
// npm exec --yes --package=deno -- deno run --allow-env tools/test-chat-api-proxy.ts
import { strict as assert } from 'node:assert';
Deno.env.set('CHAT_TEST_MODE', '1');
Deno.env.set('SUPABASE_URL', 'https://db.example.com');
Deno.env.set('SUPABASE_SERVICE_ROLE_KEY', 'service-secret');
Deno.env.set('CHAT_KEY_TEST', 'upstream-secret');
const { handler } = await import('../supabase/functions/chat-api-proxy/index.ts');
const { newKey, hashKey, proxyBase } = await import('../supabase/functions/_shared/chat-api-proxy.ts');
const RID = '11111111-1111-4111-8111-111111111111';
const RID2 = '22222222-2222-4222-8222-222222222222';
const key = newKey(), digest = await hashKey(key);
const key2 = newKey(), digest2 = await hashKey(key2);
assert.match(key, /^cap_[A-Za-z0-9_-]{43}$/); assert.match(digest, /^[a-f0-9]{64}$/);
let status = 200, contentType = 'application/json', admission = 'ok', base = 'https://vendor.example.com/v1', dns = 'public';
let calls = 0, releases = 0, admissions = 0, body: Uint8Array, signal: AbortSignal | undefined, hang = false, delayAdmission = 0, networkError = false;
let endpoint = 'responses', expectedUrl = '', expectedVersion = '2023-06-01', expectedBeta: string | null = null;
let modelIds: unknown = ['alpha', 'vendor/beta'], modelIds2: unknown = ['other'];
let listMode = false, dnsCalls = 0, failRelease = false, failAdmission = false;
let expectedMetadata: Record<string, string> = {}, responseHeaders: Record<string, string> = {};
let responseChunkSize = 1, responseCancelled = false, cancelHangs = false;
let responseBytes = new TextEncoder().encode('{ "output": [], "opaque": "你好" }');
const fetchOriginal = globalThis.fetch, dnsOriginal = Deno.resolveDns;
Deno.resolveDns = ((_: string, family: string) => {
  dnsCalls++;
  if (dns === 'hang') return new Promise(() => {});
  if (dns === 'failure') return Promise.reject(new Deno.errors.PermissionDenied());
  return Promise.resolve(family === 'A' ? dns === 'private' ? ['127.0.0.1'] : dns === 'mixed' ? ['8.8.8.8', '10.0.0.1'] : ['8.8.8.8'] : []);
}) as typeof Deno.resolveDns;
globalThis.fetch = (async (input: string | URL | Request, init: RequestInit = {}) => {
  const u = new URL(String(input));
  assert.equal(init.redirect, 'error');
  if (u.hostname === 'db.example.com') {
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer service-secret');
    const data = JSON.parse(String(init.body));
    if (u.pathname.endsWith('chat_proxy_release')) { releases++; return failRelease ? new Response(null, { status: 500 }) : Response.json(null); }
    admissions++;
    assert.equal(data.p_key_limit, 2); assert.equal(data.p_route_limit, 20);
    if (delayAdmission) await new Promise(resolve => setTimeout(resolve, delayAdmission));
    if (failAdmission) return new Response(null, { status: 500 });
    if (listMode) {
      assert.deepEqual([...new Headers(init.headers).keys()].sort(), ['apikey', 'authorization', 'content-type']);
      const valid = (data.p_route_id === RID && data.p_key_hash === digest) || (data.p_route_id === RID2 && data.p_key_hash === digest2);
      return Response.json(admission === 'ok' && valid ? { route: { exposed_model_ids: data.p_route_id === RID ? modelIds : modelIds2, base_url: 'private-route', secret_name: 'CHAT_KEY_MISSING', name: 'private-name' } } : { code: admission === 'ok' ? 'invalid_key' : admission });
    }
    assert.equal(data.p_key_hash, digest); assert.equal(data.p_route_id, RID);
    return Response.json(admission === 'ok' ? { route: { base_url: base, secret_name: 'CHAT_KEY_TEST' } } : { code: admission });
  }
  assert.equal(u.href, expectedUrl || `https://vendor.example.com/v1/${endpoint}`);
  calls++; body = init.body as Uint8Array; signal = init.signal!;
  if (networkError) throw new Error('upstream-secret https://private.example');
  const h = new Headers(init.headers);
  assert.equal(h.get('authorization'), endpoint === 'messages' ? null : 'Bearer upstream-secret');
  assert.equal(h.get('x-api-key'), endpoint === 'messages' ? 'upstream-secret' : null);
  assert.equal(h.get('anthropic-version'), endpoint === 'messages' ? expectedVersion : null);
  assert.equal(h.get('anthropic-beta'), endpoint === 'messages' ? expectedBeta : null);
  assert.equal(h.get('openai-beta'), endpoint === 'messages' ? null : expectedBeta);
  assert.equal(h.get('content-type'), 'application/json');
  assert.equal(h.get('accept'), 'application/json, text/event-stream');
  assert.equal(h.get('accept-encoding'), 'identity');
  for (const [name, value] of Object.entries(expectedMetadata)) assert.equal(h.get(name), value);
  assert.equal([...h].length, (endpoint === 'messages' ? 5 : 4) + Number(expectedBeta !== null) + Object.keys(expectedMetadata).length);
  for (const name of ['cookie', 'apikey', 'x-supabase-api-version', 'x-client-info', 'anthropic-dangerous-direct-browser-access', 'x-forwarded-authorization']) assert.equal(h.get(name), null);
  return new Response([204,205,304].includes(status) ? null : new ReadableStream<Uint8Array>({
    pull(c) { if (hang) return new Promise(() => {}); if (responseBytes.length) { c.enqueue(responseBytes.slice(0,responseChunkSize)); responseBytes = responseBytes.slice(responseChunkSize); } else c.close(); },
    cancel() { responseCancelled = true; if (cancelHangs) return new Promise(() => {}); }
  }), { status, headers: { 'content-type': contentType, 'set-cookie': 'secret', server: 'private', location: 'https://private.example', 'x-debug-key': 'secret', ...responseHeaders } });
}) as typeof fetch;
function request(raw: BodyInit = '{ "model":"untouched", "tools":[{"type":"web_search"}], "stream":false }', headers: Record<string,string | null | undefined> = {}, path = `/${RID}/v1/responses`, method = 'POST', abortSignal?: AbortSignal) {
  const h = new Headers({ authorization: `Bearer ${key}`, 'content-type': 'application/json', cookie: 'client-cookie', apikey: 'client-supabase-key' });
  for (const [name, value] of Object.entries(headers)) { if (value === null) h.delete(name); else if (value !== undefined) h.set(name, value); }
  return new Request(`https://site.example/functions/v1/chat-api-proxy${path}`, { method, headers: h, ...(method === 'POST' ? { body: raw } : {}), signal: abortSignal });
}
let n=0;
async function test(name: string, run: () => Promise<void>) {
  calls=0; releases=0; admissions=0; status=200; contentType='application/json'; admission='ok'; base='https://vendor.example.com/v1'; dns='public'; hang=false; delayAdmission=0; networkError=false;
  endpoint='responses'; expectedUrl=''; expectedVersion='2023-06-01'; expectedBeta=null;
  listMode=false; dnsCalls=0; failRelease=false; failAdmission=false; modelIds=['alpha', 'vendor/beta']; modelIds2=['other'];
  expectedMetadata={}; responseHeaders={}; responseChunkSize=1; responseCancelled=false; cancelHangs=false;
  responseBytes = new TextEncoder().encode('{ "output": [], "opaque": "你好" }');
  Deno.env.delete('CHAT_PROXY_TIMEOUT_MS'); Deno.env.delete('CHAT_PROXY_KEY_CONCURRENCY'); Deno.env.delete('CHAT_PROXY_CORS_ORIGINS');
  await run(); n++; console.log(`PASS ${name}`);
}
try {
  await test('byte-exact JSON, arbitrary Responses fields, credential isolation and header allowlist', async () => {
    const raw = '{ "model":"untouched", "tools":[], "stream":false, "new_field":123 }';
    const expected = responseBytes.slice(); const r = await handler(request(raw));
    assert.equal(r.status,200); assert.equal(new TextDecoder().decode(body),raw);
    assert.deepEqual(new Uint8Array(await r.arrayBuffer()),expected);
    for (const h of ['server','set-cookie','location','x-debug-key','content-length','access-control-allow-credentials']) assert.equal(r.headers.get(h),null);
    assert.equal(r.headers.get('access-control-allow-origin'),'*'); assert.equal(releases,1);
  });
  await test('fragmented SSE is not parsed or reserialized', async () => {
    contentType='text/event-stream'; responseBytes=new TextEncoder().encode('data: not-json\r\n\r\ndata: {"delta":"你好"}\n\n');
    const expected=responseBytes.slice(); const r=await handler(request()); assert.deepEqual(new Uint8Array(await r.arrayBuffer()),expected); assert.equal(releases,1);
  });
  await test('non-2xx retains status without exposing unrecognized JSON or arbitrary headers', async () => {
    for (const s of [401,429,500,304]) { status=s; const r=await handler(request()); assert.equal(r.status,s); assert.doesNotMatch(await r.text(),/opaque|private|secret/); assert.equal(r.headers.get('location'),null); }
    assert.equal(releases,4);
  });
  await test('provider JSON errors retain useful message, type, code, param and request ID on native endpoints', async () => {
    for (const native of ['responses', 'responses/compact', 'messages', 'chat/completions']) {
      endpoint = native; status = 403;
      const message = '本站 OpenAI 模型仅支持最新官方交互式编程客户端使用，请升级客户端至最新版本后重试';
      responseBytes = new TextEncoder().encode(JSON.stringify({ error: { message, type: 'permission_error', code: 'client_not_allowed', param: null, debug: 'private upstream-secret' }, request: { authorization: 'Bearer upstream-secret' } }));
      responseHeaders = { 'x-request-id': 'provider-request-123', 'retry-after': '30', 'x-should-retry': 'false' };
      const r = await handler(request('{}', {}, `/${RID}/v1/${native}`));
      assert.equal(r.status, 403);
      assert.deepEqual(await r.json(), { error: { message, type: 'permission_error', code: 'client_not_allowed', param: null, upstream_status: 403, request_id: 'provider-request-123' } });
      assert.equal(r.headers.get('x-request-id'), 'provider-request-123'); assert.equal(r.headers.get('retry-after'), '30');
      assert.equal(r.headers.get('x-should-retry'), 'false'); assert.match(r.headers.get('access-control-expose-headers')!, /x-request-id/);
      for (const name of ['set-cookie','location','server','x-debug-key']) assert.equal(r.headers.get(name), null);
    }
    assert.equal(releases, 4);
  });
  await test('top-level JSON, JSON error strings, plain text and HTML errors are readable', async () => {
    status = 429;
    for (const [type, raw, expected] of [
      ['application/json', '{"message":"额度不足","code":1002,"type":"quota_error"}', '额度不足'],
      ['text/plain', '{"error":"模型不可用"}', '模型不可用'],
      ['application/problem+json', '{"detail":"请求速率过快"}', '请求速率过快'],
      ['text/plain', 'Too many requests. Try again later.', 'Too many requests. Try again later.'],
      ['text/html', '<html><style>.hidden{display:none}</style><script>alert("private")</script><body><h1>Forbidden</h1><p>Client &amp; version rejected</p></body></html>', 'Forbidden Client & version rejected'],
    ]) {
      contentType = type; responseBytes = new TextEncoder().encode(raw);
      const r = await handler(request()); assert.equal(r.status, 429); const data = await r.json();
      assert.equal(data.error.message, expected); assert.equal(data.error.upstream_status, 429);
      if (raw.includes('1002')) { assert.equal(data.error.code, 1002); assert.equal(data.error.type, 'quota_error'); }
    }
    assert.equal(releases, 5);
  });
  await test('diagnostics redact provider and proxy credentials, URLs and authorization before returning them', async () => {
    status = 401;
    const credential = 'sk-otherkey1234567890';
    const message = `Invalid key: upstream-secret; proxy ${key}; Bearer other-token-value; api_key="hidden key"; ${credential}; https://vendor.example.com/private?token=abc`;
    responseBytes = new TextEncoder().encode(JSON.stringify({ error: { message, type: 'upstream-secret', code: key, param: 'https://private.example/request' }, debug: 'do not return me' }));
    responseHeaders = { 'x-request-id': 'upstream-secret', 'x-codex-turn-state': key };
    const r = await handler(request()); const raw = await r.text();
    assert.equal(r.status, 401); assert.match(JSON.parse(raw).error.message, /Invalid key/);
    for (const secret of ['upstream-secret',key,'other-token-value','hidden key',credential,'vendor.example.com','private.example','do not return me']) assert.ok(!raw.includes(secret), secret);
    assert.equal(r.headers.get('x-request-id'), null); assert.equal(r.headers.get('x-codex-turn-state'), null);
    assert.equal(releases, 1);
  });
  await test('oversized, malformed and empty error bodies preserve HTTP status with bounded fallback', async () => {
    status = 502; responseChunkSize = 65536;
    for (const [raw, headers, truncated] of [
      ['x'.repeat(32769), {}, true],
      ['upstream-secret', {'content-length':'999999'}, true],
      ['{"error":{"message":"upstream-secret"', {}, false],
      ['', {}, false],
    ] as Array<[string, Record<string,string>, boolean]>) {
      responseBytes = new TextEncoder().encode(raw); responseHeaders = headers;
      const r = await handler(request()); const data = await r.json();
      assert.equal(r.status, 502); assert.equal(data.error.message, 'Provider returned HTTP 502.');
      assert.equal(data.error.truncated === true, truncated);
    }
    responseHeaders = {}; responseBytes = new TextEncoder().encode(JSON.stringify({error:{message:'x'.repeat(5000)+'upstream-secret'}}));
    const long = await (await handler(request())).json();
    assert.equal(long.error.message.length, 4096); assert.equal(long.error.truncated, true);
    assert.equal(releases, 5);
  });
  await test('error body deadline cancels pending reads and releases even when cancellation hangs', async () => {
    Deno.env.set('CHAT_PROXY_TIMEOUT_MS','20'); status=403; hang=true; cancelHangs=true;
    const r=await handler(request()); assert.equal(r.status,504); assert.equal((await r.json()).error.code,'timeout');
    assert.equal(responseCancelled,true); assert.equal(signal!.aborted,true); assert.equal(releases,1);
  });
  await test('diagnostic read deadline retains upstream status and releases before the overall request deadline', async () => {
    Deno.env.set('CHAT_PROXY_TIMEOUT_MS','10000'); status=403; hang=true; cancelHangs=true;
    const r=await handler(request()); assert.equal(r.status,403);
    assert.equal((await r.json()).error.message,'Provider returned HTTP 403.');
    assert.equal(responseCancelled,true); assert.equal(signal!.aborted,false); assert.equal(releases,1);
  });
  await test('client abort interrupts an upstream error read and releases admission once', async () => {
    status=403; hang=true; cancelHangs=true;
    const client=new AbortController();
    const pending=handler(request('{}',{},`/${RID}/v1/responses`,'POST',client.signal));
    const cancelTimer=setTimeout(()=>client.abort(),100);
    const r=await pending; clearTimeout(cancelTimer); assert.equal(r.status,504); assert.equal(calls,1);
    assert.equal((await r.json()).error.code,'timeout');
    assert.equal(responseCancelled,true); assert.equal(signal!.aborted,true); assert.equal(releases,1);
  });
  await test('204 and 205 empty success', async () => { for (const s of [204,205]) { status=s; const r=await handler(request()); assert.equal(r.status,s); assert.equal(await r.text(),''); } assert.equal(releases,2); });
  await test('HTML success is rejected', async () => { contentType='text/html'; assert.equal((await handler(request())).status,502); assert.equal(releases,1); });
  await test('unknown, disabled, revoked, wrong-route keys and busy admission', async () => {
    for (const code of ['invalid_key','busy']) { admission=code; assert.equal((await handler(request())).status,code==='busy'?429:401); }
    assert.equal(calls,0); assert.equal(releases,0);
  });
  await test('strict path, methods and bearer format', async () => {
    for (const path of [`/${RID}/v1/responses/`,`/${RID}/v1/responses?target=x`,`/not-uuid/v1/responses`]) assert.equal((await handler(request('{}',{},path))).status,404);
    assert.equal((await handler(request('{}',{},`/${RID}/v1/responses`,'GET'))).status,405);
    assert.equal((await handler(request('{}',{},`/${RID}/v1/responses`,'OPTIONS'))).status,204);
    assert.equal((await handler(request('{}',{authorization:'Bearer invalid'}))).status,401); assert.equal(calls,0);
  });
  await test('compression, invalid content type, JSON and bounded bytes', async () => {
    assert.equal((await handler(request('{}',{'content-encoding':'gzip'}))).status,415);
    assert.equal((await handler(request('{}',{'content-type':'text/plain'}))).status,415);
    assert.equal((await handler(request('invalid'))).status,400);
    assert.equal((await handler(request('{}',{'content-length':String(12*1024*1024+1)}))).status,413);
    assert.equal((await handler(request(' '.repeat(12*1024*1024+1)))).status,413); assert.equal(calls,0);
  });
  await test('SSRF DNS and loopback, malformed endpoints rejected', async () => {
    for (const value of ['http://vendor.example.com/v1','https://127.0.0.1','https://10.0.0.1','https://user:pass@vendor.example.com','https://vendor.example.com/v1/response','https://vendor.example.com/v1/%72esponses','https://db.example.com/v1','https://vendor.example.com/chat-api-proxy/messages','https://vendor.example.com/?x=y','https://vendor.example.com/#x','https://vendor.example.com:444/v1','https://vendor.internal/v1']) await assert.rejects(()=>proxyBase(value));
    for (const mode of ['private','mixed','failure']) { dns=mode; assert.equal((await handler(request())).status,400); }
    assert.equal(calls,0); assert.equal(releases,3);
  });
  await test('cancel aborts upstream and releases without reading more bytes', async () => {
    hang=true; const r=await handler(request()); await r.body!.cancel(); assert.equal(signal!.aborted,true); assert.equal(releases,1);
  });
  await test('deadline spans response stream even without downstream reads', async () => {
    Deno.env.set('CHAT_PROXY_TIMEOUT_MS','20'); hang=true;
    const r=await handler(request()); await new Promise(resolve=>setTimeout(resolve,60));
    await assert.rejects(()=>r.text()); assert.equal(signal!.aborted,true); assert.equal(releases,1);
  });
  await test('deadline bounds unresolved DNS', async () => {
    Deno.env.set('CHAT_PROXY_TIMEOUT_MS','20'); dns='hang'; assert.equal((await handler(request())).status,504); assert.equal(releases,1);
  });
  await test('deadline bounds slow request body', async () => {
    Deno.env.set('CHAT_PROXY_TIMEOUT_MS','20');
    const req = new Request(`https://site.example/chat-api-proxy/${RID}/v1/responses`, {method:'POST',headers:{authorization:`Bearer ${key}`,'content-type':'application/json'},body:new ReadableStream({pull(){return new Promise(()=>{});}})});
    assert.equal((await handler(req)).status,504); assert.equal(releases,1);
  });
  await test('late successful admission after timeout still releases', async () => {
    Deno.env.set('CHAT_PROXY_TIMEOUT_MS','20'); delayAdmission=60;
    assert.equal((await handler(request())).status,504);
    await new Promise(resolve=>setTimeout(resolve,90)); assert.equal(releases,1); assert.equal(calls,0);
  });
  await test('network and redirect rejection redact upstream details and release', async () => {
    networkError=true; const r=await handler(request()); assert.equal(r.status,502); assert.doesNotMatch(await r.text(),/private|secret/); assert.equal(releases,1);
  });
  await test('pre-aborted request never calls upstream', async () => {
    const c=new AbortController(); c.abort(); assert.equal((await handler(request('{}',{},`/${RID}/v1/responses`,'POST',c.signal))).status,504); assert.equal(calls,0); assert.equal(releases,0);
  });
  await test('exact CORS allowlist rejects unknown browser origins and preserves CLI auth', async () => {
    Deno.env.set('CHAT_PROXY_CORS_ORIGINS', 'https://allowed.example, http://localhost:4173');
    const allowed = await handler(request('{"model":"ok"}', { origin: 'https://allowed.example' }));
    assert.equal(allowed.status, 200); assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://allowed.example'); await allowed.arrayBuffer();
    const beforeDenied = calls;
    const denied = await handler(request('{"model":"ok"}', { origin: 'https://evil.example' }));
    assert.equal(denied.status, 403); assert.equal(denied.headers.get('access-control-allow-origin'), null); assert.equal(calls, beforeDenied);
    const cli = await handler(request('{"model":"ok"}'));
    assert.equal(cli.status, 200); assert.equal(cli.headers.get('access-control-allow-origin'), null); await cli.arrayBuffer();
  });
  await test('configuration validation fails closed', async () => {
    for (const v of ['0','-1','1.2','NaN','120001']) { Deno.env.set('CHAT_PROXY_TIMEOUT_MS',v); assert.equal((await handler(request())).status,503); }
    Deno.env.delete('CHAT_PROXY_TIMEOUT_MS'); Deno.env.set('CHAT_PROXY_KEY_CONCURRENCY','0'); assert.equal((await handler(request())).status,503); assert.equal(calls,0);
  });
  await test('native JSON and fragmented SSE preserve request and response bytes on every endpoint', async () => {
    for (const native of ['responses', 'messages', 'chat/completions', 'message']) {
      endpoint = native === 'message' ? 'messages' : native;
      for (const stream of [false, true]) {
        const raw = new TextEncoder().encode(` { "model":"native", "messages":[{"role":"user","content":[{"type":"text","text":"你好"}]}], "tools":[], "stream":${stream}, "unknown":1e+02, "escaped":"\\u4f60" }\r\n`);
        let offset = 0;
        const input = new ReadableStream<Uint8Array>({ pull(c) { if (offset < raw.length) c.enqueue(raw.slice(offset, ++offset)); else c.close(); } });
        contentType = stream ? 'text/event-stream; charset=utf-8' : 'application/json; charset=utf-8';
        responseBytes = new TextEncoder().encode(stream ? ': ping\r\nevent: content_block_delta\r\ndata: {"delta":"你好"}\r\n\r\ndata: [DONE]\n\n' : '{ "native":true, "delta":"你好", "unknown":1e+02 }\r\n');
        const expected = responseBytes.slice();
        const r = await handler(request(input, { 'x-client-info': 'supabase-client', 'x-supabase-api-version': 'secret', 'x-forwarded-authorization': 'client-token', 'anthropic-dangerous-direct-browser-access': 'true' }, `/${RID}/v1/${native}`));
        assert.equal(r.status, 200); assert.deepEqual(body, raw);
        assert.equal(r.headers.get('content-type'), contentType);
        assert.deepEqual(new Uint8Array(await r.arrayBuffer()), expected);
      }
    }
    assert.equal(calls, 8); assert.equal(releases, 8);
  });
  await test('messages accepts Bearer, x-api-key or matching dual capabilities, including alias', async () => {
    endpoint = 'messages';
    for (const native of ['messages', 'message']) {
      for (const headers of [{}, { authorization: null, 'x-api-key': key }, { 'x-api-key': key }]) {
        const r = await handler(request('{}', headers, `/${RID}/v1/${native}`));
        assert.equal(r.status, 200); await r.arrayBuffer();
      }
    }
    assert.equal(admissions, 6); assert.equal(releases, 6);
  });
  await test('missing, conflicting and Supabase credentials fail before admission on every endpoint', async () => {
    for (const native of ['responses', 'messages', 'message', 'chat/completions']) {
      for (const headers of [
        { authorization: null }, { authorization: 'Bearer supabase-jwt' },
        { authorization: `Bearer ${key}`, 'x-api-key': newKey() },
        { authorization: `Bearer ${key}`, 'x-api-key': 'client-supabase-key' },
        { authorization: 'Bearer supabase-jwt', 'x-api-key': key },
        { authorization: null, 'x-api-key': 'client-supabase-key' },
        { authorization: `Bearer ${key}, Bearer ${key}` },
        { authorization: null, 'x-api-key': `${key}, ${key}` }
      ]) assert.equal((await handler(request('{}', headers, `/${RID}/v1/${native}`))).status, 401);
    }
    for (const native of ['responses', 'chat/completions']) {
      assert.equal((await handler(request('{}', { authorization: null, 'x-api-key': key }, `/${RID}/v1/${native}`))).status, 401);
      assert.equal((await handler(request('{}', { 'x-api-key': key }, `/${RID}/v1/${native}`))).status, 401);
    }
    assert.equal(admissions, 0); assert.equal(calls, 0); assert.equal(releases, 0);
  });
  await test('only endpoint-specific validated version and beta headers reach upstream', async () => {
    for (const native of ['responses', 'chat/completions', 'messages']) {
      endpoint = native;
      expectedVersion = '2023-06-01';
      expectedBeta = native === 'messages' ? 'prompt-caching-2024-07-31, tools-2024-04-04' : 'responses=v1, assistants=v2';
      const r = await handler(request('{}', {
        'anthropic-version': expectedVersion,
        'anthropic-beta': native === 'messages' ? expectedBeta : 'must-not-forward',
        'openai-beta': native === 'messages' ? 'must-not-forward' : expectedBeta,
      }, `/${RID}/v1/${native}`));
      assert.equal(r.status, 200); await r.arrayBuffer();
    }
    const before = calls;
    for (const headers of [
      { 'anthropic-version': '2023-02-29' }, { 'anthropic-version': 'latest' },
      { 'anthropic-version': '2023-06-01, 2023-06-01' }, { 'anthropic-beta': '' },
      { 'anthropic-beta': 'token;secret=value' }, { 'anthropic-beta': 'token,' },
      { 'anthropic-beta': 'x'.repeat(1025) }, { 'anthropic-beta': 'https://private.example' }
    ]) assert.equal((await handler(request('{}', headers, `/${RID}/v1/messages`))).status, 400);
    for (const native of ['responses', 'chat/completions']) assert.equal((await handler(request('{}', { 'openai-beta': 'token;secret=value' }, `/${RID}/v1/${native}`))).status, 400);
    assert.equal(calls, before); assert.equal(releases, admissions);
  });
  await test('base and explicit endpoint URLs normalize before selecting each native endpoint', async () => {
    for (const prefix of ['/v1', '/gateway/provider/v1', '']) {
      for (const suffix of ['', '/responses', '/responses/compact', '/messages', '/message', '/chat/completions']) {
        base = `https://vendor.example.com${prefix}${suffix}/`;
        assert.equal(await proxyBase(base), `https://vendor.example.com${prefix}`);
        for (const native of ['responses', 'responses/compact', 'messages', 'chat/completions']) {
          endpoint = native; expectedUrl = `https://vendor.example.com${prefix}/${native}`;
          const r = await handler(request('{}', {}, `/${RID}/v1/${native}`));
          assert.equal(r.status, 200); await r.arrayBuffer();
        }
      }
    }
    assert.equal(calls, 72); assert.equal(releases, 72);
  });
  await test('preflight allows native credentials, versions and bounded client metadata on canonical and alias paths', async () => {
    for (const native of ['responses', 'responses/compact', 'chat/completions', 'messages', 'message']) {
      const r = await handler(request('{}', { origin: 'https://allowed.example' }, `/${RID}/v1/${native}`, 'OPTIONS'));
      assert.equal(r.status, 204);
      const claude = native === 'messages' || native === 'message';
      const allowed = r.headers.get('access-control-allow-headers')!.split(', ');
      for (const name of ['authorization','content-type','user-agent','x-stainless-package-version']) assert.ok(allowed.includes(name));
      for (const name of claude ? ['x-api-key','anthropic-version','anthropic-beta'] : ['openai-beta','originator','session-id','thread-id','session_id','x-codex-turn-state']) assert.ok(allowed.includes(name));
      for (const name of ['cookie','apikey','x-forwarded-authorization','chatgpt-account-id']) assert.ok(!allowed.includes(name));
      assert.equal(r.headers.get('access-control-allow-credentials'), null);
      for (const suffix of ['/', '?target=x']) assert.equal((await handler(request('{}', {}, `/${RID}/v1/${native}${suffix}`))).status, 404);
      assert.equal((await handler(request('{}', {}, `/${RID}/v1/${native}`, 'GET'))).status, 405);
    }
    assert.equal(calls, 0); assert.equal(admissions, 0);
  });
  await test('current and legacy official-client metadata reach upstream unchanged without synthesizing identity', async () => {
    for (const native of ['responses', 'responses/compact', 'chat/completions']) {
      endpoint = native;
      expectedMetadata = {
        'user-agent':'codex_cli_rs/0.0.0-test (test OS)', originator:'codex_cli_rs', version:'0.0.0-test',
        'session-id':'session-new', 'thread-id':'thread-new', session_id:'session-legacy', conversation_id:'conversation-legacy',
        'x-client-request-id':'client-request-1', 'x-codex-turn-state':'routing-state-1',
        'x-codex-turn-metadata':'{"turn_id":"turn-1"}', 'x-codex-beta-features':'feature-a',
        'x-codex-exclude':'tools', 'x-codex-exclude-stream-fields':'delta.sequence_number',
        'x-stainless-package-version':'test-sdk',
      };
      const raw = '{ "model":"unchanged", "tools":[{"type":"function","name":"test"}], "stream":true, "new_official_field":123 }';
      const r = await handler(request(raw, { ...expectedMetadata, 'chatgpt-account-id':'private-account', 'x-oai-attestation':'private-attestation' }, `/${RID}/v1/${native}`));
      assert.equal(r.status,200); assert.equal(new TextDecoder().decode(body),raw); await r.text();
    }
    expectedMetadata={}; endpoint='responses';
    await (await handler(request())).text(); // The fetch mock's exact header count proves no synthetic client identity.
    assert.equal(releases,4);
  });
  await test('oversized client metadata is rejected before an upstream request', async () => {
    for (const headers of [
      {'user-agent':'x'.repeat(4097)},
      {'x-codex-turn-metadata':'x'.repeat(4097)},
      Object.fromEntries(['user-agent','originator','version','session-id','thread-id'].map(name=>[name,'x'.repeat(4096)])),
    ]) assert.equal((await handler(request('{}',headers))).status,400);
    assert.equal(calls,0); assert.equal(releases,3);
  });
  await test('SSE preserves response bytes and returns sticky routing state for the next request', async () => {
    contentType='text/event-stream'; const raw='data: {"type":"response.created"}\n\ndata: [DONE]\n\n';
    responseBytes=new TextEncoder().encode(raw); responseHeaders={'x-codex-turn-state':'opaque-routing-state','x-request-id':'provider-req','retry-after-ms':'250'};
    const first=await handler(request()); assert.equal(await first.text(),raw);
    assert.equal(first.headers.get('x-codex-turn-state'),'opaque-routing-state'); assert.equal(first.headers.get('retry-after-ms'),'250');
    expectedMetadata={'x-codex-turn-state':first.headers.get('x-codex-turn-state')!};
    const next=await handler(request('{}',expectedMetadata)); await next.text(); assert.equal(next.status,200); assert.equal(releases,2);
  });
  await test('revoked routes, busy leases, deadlines, redirects and stream cancellation cover new endpoints', async () => {
    for (const native of ['messages', 'chat/completions', 'message']) {
      endpoint = native === 'message' ? 'messages' : native;
      for (const code of ['invalid_key', 'disabled', 'revoked', 'busy']) {
        admission = code; const before = calls;
        assert.equal((await handler(request('{}', {}, `/${RID}/v1/${native}`))).status, code === 'busy' ? 429 : 401);
        assert.equal(calls, before);
      }
      admission = 'ok'; hang = true;
      let beforeRelease = releases;
      const r = await handler(request('{}', {}, `/${RID}/v1/${native}`));
      assert.equal(r.status, 200); await r.body!.cancel();
      assert.equal(signal!.aborted, true); assert.equal(releases, beforeRelease + 1);
      Deno.env.set('CHAT_PROXY_TIMEOUT_MS', '20');
      beforeRelease = releases;
      const timed = await handler(request('{}', {}, `/${RID}/v1/${native}`));
      await new Promise(resolve => setTimeout(resolve, 60)); await assert.rejects(() => timed.text());
      assert.equal(signal!.aborted, true); assert.equal(releases, beforeRelease + 1);
      Deno.env.delete('CHAT_PROXY_TIMEOUT_MS'); hang = false; status = 307;
      const redirect = await handler(request('{}', {}, `/${RID}/v1/${native}`));
      assert.equal(redirect.status, 307); assert.equal(redirect.headers.get('location'), null); assert.doesNotMatch(await redirect.text(), /private|secret/);
      status = 200; networkError = true;
      const failed = await handler(request('{}', {}, `/${RID}/v1/${native}`));
      assert.equal(failed.status, 502); assert.doesNotMatch(await failed.text(), /private|secret/); networkError = false;
    }
  });
  await test('tiny and empty request fragments preserve bytes with bounded aggregation', async () => {
    const raw = new TextEncoder().encode(` {"opaque":"${'x'.repeat(70000)}你好","tools":[],"stream":false} \r\n`);
    let offset = 0, empty = false;
    const input = new ReadableStream<Uint8Array>({ pull(c) {
      if (offset === raw.length) { c.close(); return; }
      empty = !empty;
      c.enqueue(empty ? new Uint8Array() : raw.subarray(offset, ++offset));
    } });
    const r = await handler(request(input, { 'content-length': '1' }));
    assert.equal(r.status, 200); assert.deepEqual(body, raw); await r.arrayBuffer();
    assert.equal(input.locked, false); assert.equal(releases, 1);
  });
  await test('actual body overflow cancels underreported stream and releases admission', async () => {
    let cancelled = false, reads = 0;
    const input = new ReadableStream<Uint8Array>({ pull(c) {
      reads++; c.enqueue(new Uint8Array(64 * 1024));
    }, cancel() { cancelled = true; } }, { highWaterMark: 0 });
    const r = await handler(request(input, { 'content-length': '1' }));
    assert.equal(r.status, 413); assert.equal((await r.json()).error.code, 'request_too_large');
    assert.equal(reads, 193); assert.equal(cancelled, true); assert.equal(input.locked, false);
    assert.equal(calls, 0); assert.equal(releases, 1);
  });
  await test('body deadline and client abort cancel a pending read and release once', async () => {
    for (const clientAbort of [false, true]) {
      Deno.env.set('CHAT_PROXY_TIMEOUT_MS', clientAbort ? '120000' : '20');
      const abort = new AbortController(); let cancelled = false, started!: () => void;
      const reading = new Promise<void>(resolve => { started = resolve; });
      const input = new ReadableStream<Uint8Array>({ pull() { started(); return new Promise(() => {}); }, cancel() { cancelled = true; return new Promise(() => {}); } }, { highWaterMark: 0 });
      const before = releases;
      const pending = handler(request(input, {}, `/${RID}/v1/responses`, 'POST', abort.signal));
      await reading; if (clientAbort) abort.abort();
      const r = await pending;
      assert.equal(r.status, 504); assert.equal((await r.json()).error.code, 'timeout');
      assert.equal(cancelled, true); assert.equal(input.locked, false); assert.equal(releases, before + 1);
    }
    assert.equal(calls, 0); assert.equal(releases, 2);
  });
  await test('invalid capability never reads request body or acquires a lease', async () => {
    let reads = 0;
    const input = new ReadableStream<Uint8Array>({ pull() { reads++; return new Promise(() => {}); } }, { highWaterMark: 0 });
    assert.equal((await handler(request(input, { authorization: 'Bearer invalid' }))).status, 401);
    assert.equal(reads, 0); assert.equal(input.locked, false); assert.equal(admissions, 0); assert.equal(calls, 0);
    await input.cancel();
  });
  await test('model lists are route isolated and never access provider or secrets', async () => {
    listMode = true; dns = 'hang';
    for (const [rid, capability, ids] of [[RID, key, ['alpha', 'vendor/beta']], [RID2, key2, ['other']]] as const) {
      const r = await handler(request('{}', { authorization: `Bearer ${capability}`, 'content-type': null }, `/${rid}/v1/models`, 'GET'));
      assert.equal(r.status, 200);
      assert.deepEqual(await r.json(), { object: 'list', data: ids.map(id => ({ id, object: 'model', created: 0, owned_by: 'club' })) });
      assert.equal(r.headers.get('cache-control'), 'no-store');
    }
    for (const [rid, capability] of [[RID, key2], [RID2, key]]) {
      const r = await handler(request('{}', { authorization: `Bearer ${capability}` }, `/${rid}/v1/models`, 'GET'));
      assert.equal(r.status, 401); assert.doesNotMatch(await r.text(), /private|secret|alpha|other/);
    }
    assert.equal(calls, 0); assert.equal(dnsCalls, 0); assert.equal(admissions, 4); assert.equal(releases, 2);
  });
  await test('model list handles empty, maximum and malformed stored arrays', async () => {
    listMode = true;
    for (const ids of [[], Array.from({ length: 100 }, (_, i) => `model-${i}`)]) {
      modelIds = ids;
      const r = await handler(request('{}', {}, `/${RID}/v1/models`, 'GET'));
      assert.equal(r.status, 200); assert.deepEqual((await r.json()).data.map((item: { id: string }) => item.id), ids);
    }
    for (const ids of [undefined, null, 'bad', [''], ['ok', 42], Array(101).fill('x')]) {
      modelIds = ids;
      const r = await handler(request('{}', {}, `/${RID}/v1/models`, 'GET'));
      assert.equal(r.status, 503); assert.doesNotMatch(await r.text(), /private|secret/);
    }
    assert.equal(admissions, 8); assert.equal(releases, 8); assert.equal(calls, 0); assert.equal(dnsCalls, 0);
  });
  await test('model list credentials, denied routes and busy leases', async () => {
    listMode = true;
    for (const headers of [{}, { authorization: null, 'x-api-key': key }, { 'x-api-key': key }]) {
      const r = await handler(request('{}', headers, `/${RID}/v1/models`, 'GET'));
      assert.equal(r.status, 200); await r.text();
    }
    for (const headers of [
      { authorization: null }, { authorization: 'Bearer invalid' }, { authorization: null, 'x-api-key': 'invalid' },
      { 'x-api-key': key2 }, { authorization: 'Bearer invalid', 'x-api-key': key },
      { authorization: `Bearer ${key}, Bearer ${key}` }, { authorization: null, 'x-api-key': `${key}, ${key}` }
    ]) assert.equal((await handler(request('{}', headers, `/${RID}/v1/models`, 'GET'))).status, 401);
    assert.equal(admissions, 3);
    for (const code of ['invalid_key', 'disabled', 'revoked', 'busy']) {
      admission = code;
      assert.equal((await handler(request('{}', {}, `/${RID}/v1/models`, 'GET'))).status, code === 'busy' ? 429 : 401);
    }
    assert.equal(releases, 3); assert.equal(calls, 0); assert.equal(dnsCalls, 0);
  });
  await test('model list path, method and CORS preflight', async () => {
    listMode = true; Deno.env.set('CHAT_PROXY_CORS_ORIGINS', 'https://allowed.example');
    const path = `/${RID}/v1/models`;
    const sdkHeaders = [
      'authorization', 'x-api-key', 'content-type', 'openai-beta', 'anthropic-version', 'anthropic-beta',
      'anthropic-dangerous-direct-browser-access', 'x-stainless-lang', 'x-stainless-package-version',
      'x-stainless-os', 'x-stainless-arch', 'x-stainless-runtime', 'x-stainless-runtime-version',
      'x-stainless-retry-count', 'x-stainless-timeout', 'x-app', 'user-agent',
      'originator', 'version', 'session-id', 'thread-id', 'session_id', 'conversation_id', 'x-client-request-id',
      'x-codex-turn-state', 'x-codex-turn-metadata', 'x-codex-beta-features', 'x-codex-exclude', 'x-codex-exclude-stream-fields'
    ];
    const preflightHeaders = { 'access-control-request-method': 'GET', 'access-control-request-headers': sdkHeaders.join(', ') };
    const preflight = await handler(request('{}', { ...preflightHeaders, origin: 'https://allowed.example' }, path, 'OPTIONS'));
    assert.equal(preflight.status, 204); assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://allowed.example');
    assert.equal(preflight.headers.get('access-control-allow-methods'), 'GET, OPTIONS');
    assert.deepEqual(preflight.headers.get('access-control-allow-headers')!.split(', ').sort(), [...sdkHeaders].sort());
    assert.equal(preflight.headers.get('access-control-allow-credentials'), null);
    const deniedPreflight = await handler(request('{}', { ...preflightHeaders, origin: 'https://evil.example' }, path, 'OPTIONS'));
    assert.equal(deniedPreflight.status, 403); assert.equal(deniedPreflight.headers.get('access-control-allow-origin'), null);
    assert.equal((await handler(request('{}', { origin: 'https://evil.example' }, path, 'GET'))).status, 403);
    for (const suffix of ['/', '?x=1', '?']) for (const method of ['GET', 'OPTIONS']) assert.equal((await handler(request('{}', {}, path + suffix, method))).status, 404);
    for (const method of ['POST', 'PUT', 'DELETE', 'HEAD']) assert.equal((await handler(request('{}', {}, path, method))).status, 405);
    const metadata = Object.fromEntries(sdkHeaders.filter(name => name !== 'authorization' && name !== 'x-api-key').map(name => [name, 'sdk-metadata']));
    const allowed = await handler(request('{}', { ...metadata, origin: 'https://allowed.example' }, path, 'GET'));
    assert.equal(allowed.status, 200); assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://allowed.example');
    assert.equal(admissions, 1); assert.equal(releases, 1); assert.equal(calls, 0);
  });
  await test('model list releases on failures, timeout and client cancellation', async () => {
    listMode = true;
    failAdmission = true;
    assert.equal((await handler(request('{}', {}, `/${RID}/v1/models`, 'GET'))).status, 503);
    assert.equal(releases, 0); failAdmission = false;
    failRelease = true;
    assert.equal((await handler(request('{}', {}, `/${RID}/v1/models`, 'GET'))).status, 200);
    assert.equal(releases, 1); failRelease = false;
    Deno.env.set('CHAT_PROXY_TIMEOUT_MS', '20'); delayAdmission = 60;
    assert.equal((await handler(request('{}', {}, `/${RID}/v1/models`, 'GET'))).status, 504);
    await new Promise(resolve => setTimeout(resolve, 90)); assert.equal(releases, 2);
    Deno.env.delete('CHAT_PROXY_TIMEOUT_MS');
    const abort = new AbortController();
    const pending = handler(request('{}', {}, `/${RID}/v1/models`, 'GET', abort.signal));
    await new Promise(resolve => setTimeout(resolve, 10)); abort.abort();
    assert.equal((await pending).status, 504);
    await new Promise(resolve => setTimeout(resolve, 90)); assert.equal(releases, 3);
    const pre = new AbortController(); pre.abort();
    assert.equal((await handler(request('{}', {}, `/${RID}/v1/models`, 'GET', pre.signal))).status, 504);
    assert.equal(releases, 3); assert.equal(calls, 0); assert.equal(dnsCalls, 0);
  });
  console.log(`${n} proxy groups passed; no real network calls.`);
} finally { globalThis.fetch=fetchOriginal; Deno.resolveDns=dnsOriginal; }
