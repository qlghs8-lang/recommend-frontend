const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { transformFileSync } = require('@babel/core');

// Load the same ES modules as ChatPage. Supply browser globals and a loopback-only base URL.
function client(origin, requests) {
  const modules = { './axiosInstance': { defaults: { baseURL: origin } } };
  const storage = new Map([['token', 'synthetic-owner']]);
  const localFetch = (url, options) => {
    assert.equal(new URL(url).origin, origin);
    requests.push([options.method, url]);
    return fetch(url, { ...options, redirect: 'error' });
  };
  for (const name of ['chatApi', 'chatStream']) {
    const { code } = transformFileSync(path.join(__dirname, '../src/api', name + '.js'), {
      babelrc: false, configFile: false, plugins: ['@babel/plugin-transform-modules-commonjs'],
    });
    const exports = {};
    new Function('exports', 'require', 'window', 'localStorage', 'fetch', code)(
      exports, key => modules[key], { crypto: globalThis.crypto },
      { getItem: key => storage.get(key) }, localFetch);
    modules['./' + name] = exports;
  }
  return modules['./chatStream'];
}

test('ChatPage stream transport over real loopback HTTP', { timeout: 15000 }, async t => {
  const requests = [], received = [], history = [];
  let mode, active;
  const server = http.createServer(async (req, res) => {
    const reject = status => res.writeHead(status).end();
    const match = /^\/api\/chat\/rooms\/7\/streams\/([a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12})$/.exec(req.url);
    if (!match) return reject(404);
    if (req.headers.authorization !== 'Bearer synthetic-owner') return reject(401);
    received.push(req.method);
    if (req.method === 'DELETE') {
      if (active?.url !== req.url) return reject(404);
      active.end();
      active = null;
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"cancelled":true}');
    }
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') return reject(400);
    let body = '';
    req.setEncoding('utf8');
    for await (const chunk of req) body += chunk;
    if (body !== JSON.stringify({ message: '추천' })) return reject(400);
    res.writeHead(200, { 'Content-Type': 'text/event-stream;charset=UTF-8' });
    const event = (name, data) => res.write('event:' + name + '\ndata:' + JSON.stringify(data) + '\n\n');
    event('started', { requestId: match[1] });
    event('progress', { stage: 'generating' });
    event('heartbeat', {});
    if (mode === 'stop') {
      active = { url: req.url, end: () => res.end() };
      return;
    }
    if (mode === 'incomplete') return res.end();
    if (mode === 'error') event('error', { status: 503, code: 'AI_BUSY' });
    if (mode === 'completed') {
      event('progress', { stage: 'saving' });
      const messages = [{ id: 1, role: 'user', text: '추천' }, { id: 2, role: 'assistant', text: '합성 작품' }];
      history.push(...messages);
      event('completed', { room: { id: 7, messageCount: 2 }, messages, catalogGrounded: true });
    }
    res.end();
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => { server.close(); server.closeAllConnections(); });
  const { streamRoomMessage, stopRoomMessage } = client('http://127.0.0.1:' + server.address().port, requests);
  for (mode of ['completed', 'error', 'incomplete', 'stop']) {
    await t.test(mode, async () => {
      received.length = requests.length = 0;
      const controller = new AbortController(), stages = [];
      const turn = streamRoomMessage(7, '추천', controller.signal, stage => {
        stages.push(stage);
        if (mode === 'stop') stopRoomMessage(controller);
      });
      if (mode === 'completed') {
        assert.deepEqual((await turn).messages, history);
        assert.deepEqual(stages, ['generating', 'generating', 'saving']);
      } else if (mode === 'error') {
        await assert.rejects(turn, { response: { status: 503, data: { code: 'AI_BUSY' } } });
      } else if (mode === 'incomplete') {
        await assert.rejects(turn, { code: 'CHAT_STREAM_INCOMPLETE' });
      } else {
        await assert.rejects(turn, { name: 'AbortError' });
        assert.equal(active, null);
      }
      const expected = ['incomplete', 'stop'].includes(mode) ? ['POST', 'DELETE'] : ['POST'];
      assert.deepEqual(received, expected);
      assert.deepEqual(requests.map(([method]) => method), expected);
      assert.equal(new Set(requests.map(([, url]) => url)).size, 1);
      assert.equal(history.length, 2);
    });
  }
});
