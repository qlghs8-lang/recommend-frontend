const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createFixture } = require('./chat-ui-fixture.cjs');

test('loopback fixture isolates owners, preserves failed turns and exposes no external requests', async () => {
  const { server, counts } = createFixture({ delayMs: 1 });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const call = (route, method = 'GET', body, account = 'alice', extra = {}) => fetch(origin + route, {
    method, headers: { Authorization: `Bearer ui-fixture-${account}`, 'Content-Type': 'application/json', ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  try {
    assert.equal((await call('/api/chat/rooms', 'GET', undefined, 'unknown')).status, 401);
    assert.equal((await call('/api/chat/rooms', 'GET', undefined, 'alice', { Origin: 'https://untrusted.invalid' })).status, 403);
    const room = await (await call('/api/chat/rooms', 'POST')).json();
    const route = `/api/chat/rooms/${room.id}/messages`;
    assert.equal((await call(route, 'POST', { message: '질문' }, 'bob')).status, 404);
    assert.equal((await call(route, 'POST', { message: '질문', userId: 2 })).status, 400);
    const response = await call(route, 'POST', { message: 'SF 추천' });
    const turn = await response.json(); assert.equal(response.status, 200);
    assert.equal(turn.messages[1].contents[0].id, 42); assert.equal(turn.catalogGrounded, true);
    await call('/__fixture/mode', 'POST', { account: 'alice', mode: 'error' });
    assert.equal((await call(route, 'POST', { message: '실패' })).status, 503);
    assert.equal((await (await call(route)).json()).messages.length, 2);
    await call('/__fixture/mode', 'POST', { account: 'alice', mode: 'expired' });
    assert.equal((await call(route, 'POST', { message: '만료' })).status, 401);
    assert.equal((await (await call(route)).json()).messages.length, 2);
    assert.equal((await call(`/api/chat/rooms/${room.id}`, 'DELETE', undefined, 'bob')).status, 404);
    assert.equal((await call(`/api/chat/rooms/${room.id}`, 'DELETE')).status, 204);
    assert.equal((await call(route)).status, 404);
    assert.equal(counts.successfulTurns, 1); assert.equal(counts.failures, 2);
    assert.equal((await (await call('/__fixture/stats')).json()).externalCalls, 0);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
