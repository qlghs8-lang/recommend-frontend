// Test-only, loopback HTTP fixture. No provider, database, JWT verification or real login.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

function createFixture({ buildRoot, delayMs = 1200 } = {}) {
  const owners = new Map(['alice', 'bob'].map(name => [name, { rooms: [], mode: 'normal',
    reaction: { liked: false, disliked: false, bookmarked: false } }]));
  let nextRoom = 1, nextMessage = 1;
  const counts = { sends: 0, successfulTurns: 0, failures: 0, details: 0, deletes: 0 };
  const content = { id: 42, title: '우주 탐험 (합성 작품)', type: 'MOVIE', genres: 'Science Fiction',
    overview: '브라우저 검사용 합성 작품의 줄거리입니다.', posterUrl: '/__fixture/poster.svg' };
  const timers = new Set();
  const json = (res, status, data) => {
    if (res.destroyed) return;
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(data === undefined ? undefined : JSON.stringify(data));
  };
  const summary = room => ({ id: room.id, title: room.title, messageCount: room.messages.length });
  const delay = task => { const timer = setTimeout(() => { timers.delete(timer); task(); }, delayMs); timers.add(timer); };
  const server = http.createServer(async (req, res) => {
    try {
      // The fixture is deliberately same-origin; unknown origins receive no CORS grant.
      if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return json(res, 403, {});
      const url = new URL(req.url, 'http://127.0.0.1');
      const route = url.pathname;
      let size = 0, body = '';
      for await (const chunk of req) { size += chunk.length; if (size > 8192) { json(res, 413, {}); return; } body += chunk; }
      const data = body ? JSON.parse(body) : {};
      if (route === '/__fixture/stats') return json(res, 200, { ...counts, externalCalls: 0 });
      if (route === '/__fixture/mode' && req.method === 'POST') {
        assert(['alice', 'bob'].includes(data.account)); assert(['normal', 'error', 'expired'].includes(data.mode));
        owners.get(data.account).mode = data.mode; return json(res, 200, { configured: true });
      }
      if (route === '/__fixture') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
          'Content-Security-Policy': "default-src 'self'; script-src 'unsafe-inline'; connect-src 'self'" });
        return res.end(`<!doctype html><html lang="ko"><meta charset="utf-8"><title>로컬 채팅 검증 제어</title>
          <h1>로컬 합성 API · 실제 계정/AI 아님</h1><p>이 탭에서 전환하면 다른 채팅 탭에 storage 이벤트가 전달됩니다.</p>
          <button onclick="select('alice')">계정 A로 전환</button><button onclick="select('bob')">계정 B로 전환</button>
          <button onclick="localStorage.removeItem('token'); statusText.textContent='로그아웃';">로그아웃</button>
          <button onclick="mode('normal')">정상 응답</button><button onclick="mode('error')">다음 전송 오류</button>
          <button onclick="mode('expired')">다음 전송 세션 만료</button><a href="/chat" target="_blank">채팅 열기</a>
          <p id="statusText">대기</p><button onclick="stats()">요청 수 확인</button><pre id="counts"></pre>
          <script>let account='alice';function select(name){account=name;localStorage.setItem('token','ui-fixture-'+name);
          statusText.textContent=name==='alice'?'계정 A 선택':'계정 B 선택';}
          async function mode(value){await fetch('/__fixture/mode',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({account,mode:value})});statusText.textContent=value;}
          async function stats(){counts.textContent=JSON.stringify(await(await fetch('/__fixture/stats')).json());}</script></html>`);
      }
      if (route === '/__fixture/poster.svg') {
        res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
        return res.end('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="270"><rect width="180" height="270" fill="#17344d"/><circle cx="90" cy="110" r="45" fill="#eacb74"/><text x="25" y="205" fill="white">TEST CATALOG</text></svg>');
      }
      if (route.startsWith('/api/') || route.startsWith('/contents/') || route === '/user/me'
          || (route === '/login' && req.method === 'POST')) {
        const account = [...owners.keys()].find(name => req.headers.authorization === `Bearer ui-fixture-${name}`);
        if (!account) return json(res, 401, { code: 'UNAUTHORIZED' });
        const owner = owners.get(account);
        if (route === '/api/chat/rooms' && req.method === 'GET')
          return json(res, 200, { rooms: owner.rooms.map(summary).reverse(), hasMore: false, nextBefore: null });
        if (route === '/api/chat/rooms' && req.method === 'POST') {
          const room = { id: nextRoom++, title: '새 대화', messages: [] }; owner.rooms.push(room);
          return json(res, 201, summary(room));
        }
        const match = /^\/api\/chat\/rooms\/(\d+)(\/messages)?$/.exec(route);
        if (match) {
          const room = owner.rooms.find(item => item.id === Number(match[1]));
          if (!room) return json(res, 404, { code: 'CHAT_NOT_FOUND' });
          if (match[2] && req.method === 'GET') return json(res, 200, {
            room: summary(room), messages: room.messages, hasMore: false, nextBefore: null,
          });
          if (match[2] && req.method === 'POST') {
            counts.sends++;
            if (typeof data.message !== 'string' || !data.message.trim() || data.message.length > 2000
                || Object.keys(data).some(key => key !== 'message')) return json(res, 400, { code: 'INVALID_INPUT' });
            const mode = owner.mode; owner.mode = 'normal';
            return delay(() => {
              if (mode !== 'normal') { counts.failures++; return json(res, mode === 'expired' ? 401 : 503, { message: 'PRIVATE FIXTURE ERROR' }); }
              const messages = [{ id: nextMessage++, role: 'user', text: data.message },
                { id: nextMessage++, role: 'assistant', text: '합성 카탈로그에서 우주 탐험을 추천합니다.\n출처: https://www.themoviedb.org/movie/42\n<img src=x onerror="alert(1)">', contents: [content] }];
              room.messages.push(...messages); room.title = data.message.slice(0, 30); counts.successfulTurns++;
              json(res, 200, { room: summary(room), messages, catalogGrounded: true });
            });
          }
          if (!match[2] && req.method === 'DELETE') {
            owner.rooms = owner.rooms.filter(item => item !== room); counts.deletes++; return json(res, 204);
          }
        }
        if (route === '/contents/42' && req.method === 'GET') { counts.details++; return json(res, 200, content); }
        const interaction = /^\/api\/interactions\/42\/(view|state|like|dislike|bookmark)$/.exec(route);
        if (interaction) {
          const reaction = owner.reaction;
          if (interaction[1] === 'view') return json(res, 200, {});
          const flag = { like: 'liked', dislike: 'disliked', bookmark: 'bookmarked' }[interaction[1]];
          if (flag && req.method === 'POST') reaction[flag] = !reaction[flag];
          return json(res, 200, reaction);
        }
        if (route === '/user/me') return json(res, 200, { role: 'USER', nickname: '합성 계정' });
        return json(res, 404, {});
      }
      if (req.method !== 'GET' || !buildRoot) return json(res, 404, {});
      const root = path.resolve(buildRoot);
      const file = path.resolve(root, '.' + decodeURIComponent(route));
      if (!file.startsWith(root + path.sep)) return json(res, 404, {});
      let selected = file;
      if (!fs.existsSync(selected) || !fs.statSync(selected).isFile()) selected = path.join(root, 'index.html');
      const types = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon' };
      res.writeHead(200, { 'Content-Type': types[path.extname(selected)] || 'application/octet-stream', 'Cache-Control': 'no-store',
        'Content-Security-Policy': "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'" });
      fs.createReadStream(selected).pipe(res);
    } catch { json(res, 400, { code: 'FIXTURE_REJECTED' }); }
  });
  server.on('close', () => { for (const timer of timers) clearTimeout(timer); timers.clear(); });
  return { server, counts };
}

module.exports = { createFixture };
if (require.main === module) {
  assert(process.argv[2] === '--serve', 'Explicit --serve is required');
  const buildRoot = path.resolve(__dirname, '../build'); assert(fs.existsSync(path.join(buildRoot, 'index.html')));
  const { server } = createFixture({ buildRoot });
  server.listen(0, '127.0.0.1', () => console.log(JSON.stringify({ fixture: 'CHAT_UI_SYNTHETIC_ONLY',
    origin: `http://127.0.0.1:${server.address().port}`, maxLifetimeSeconds: 900, externalCalls: 0 })));
  const timeout = setTimeout(() => server.close(), 900000); timeout.unref();
  process.on('SIGINT', () => server.close()); process.on('SIGTERM', () => server.close());
}
