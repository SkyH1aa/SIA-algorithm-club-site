// deno run tools/test-chat-opencode.ts (no network, credentials or provider calls).
import { strict as assert } from 'node:assert';
import { addOpenCodeHeaders, openCodeConfig, OpenCodeError } from '../supabase/functions/_shared/chat-opencode.ts';

const provider = {id: 'provider-a', base_url: 'https://opencode.ai/inference/go/openai/v1'};
const headers = (config = provider, user = 'member-a', conversation = 'conversation-a') =>
  addOpenCodeHeaders(new Headers({authorization: 'Bearer local-fixture', 'content-type': 'application/json'}), config, user, conversation);
assert.deepEqual(openCodeConfig(), {is_opencode: false, opencode_session_id: null});
assert.deepEqual(openCodeConfig(true, '  club.1-session:abc_2  '), {is_opencode: true, opencode_session_id: 'club.1-session:abc_2'});
for (const enabled of [null, 'true', 1, [], {}]) assert.throws(() => openCodeConfig(enabled), OpenCodeError);
for (const prefix of [true, 1, [], {}, '-bad', 'bad session', 'a'.repeat(81), '中文', 'a\r\nx-injected: yes', 'a\nb']) {
  assert.throws(() => openCodeConfig(true, prefix), OpenCodeError);
}
for (const prefix of [null, '', ' ', 'a'.repeat(80), 'club_1:session.2-3']) assert.doesNotThrow(() => openCodeConfig(true, prefix));

const original = await headers();
const key = original.get('x-opencode-session');
assert.match(key!, /^sia-chat-[a-f0-9]{64}$/);
assert.equal(original.get('user-agent'), 'SIA-AIChat/1.0');
assert.equal(original.get('authorization'), 'Bearer local-fixture');
assert.equal((await headers()).get('x-opencode-session'), key, 'follow-ups and retries keep one conversation key');
assert.notEqual((await headers(provider, 'member-b')).get('x-opencode-session'), key, 'members have distinct routing keys');
assert.notEqual((await headers(provider, 'member-a', 'conversation-b')).get('x-opencode-session'), key, 'new conversations get distinct routing keys');
assert.notEqual((await headers({...provider, id: 'provider-b'})).get('x-opencode-session'), key);
assert(!key!.includes('member-a') && !key!.includes('conversation-a'), 'opaque key does not expose raw account or conversation identifiers');
const gateway = {...provider, base_url: 'https://gateway.example.com/v1', is_opencode: true, opencode_session_id: 'my-club'};
assert.match((await headers(gateway)).get('x-opencode-session')!, /^my-club-[a-f0-9]{64}$/);
for (const base_url of ['https://provider.example.com/v1', 'https://opencode.ai.example.com/v1', 'https://opencode.ai@provider.example.com/v1']) {
  const result = await headers({...provider, base_url});
  assert.equal(result.get('x-opencode-session'), null);
  assert.equal(result.get('user-agent'), null);
}
console.log('PASS OpenCode: direct URL and gateway opt-in, stable per-conversation routing, account/provider isolation, client identity and strict prefix validation');
