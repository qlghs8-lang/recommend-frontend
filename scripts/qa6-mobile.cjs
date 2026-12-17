const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.QA6_PLAYWRIGHT || path.join(process.env.USERPROFILE,
  '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));

const touch = process.argv.includes('--touch');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function inspect(browser, width, height) {
  const mobile = width < 768;
  const p = await browser.newPage({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
  p.setDefaultTimeout(8000);
  await p.addInitScript(() => localStorage.setItem('token', 'synthetic'));
  const room = { id: 1, title: '합성 대화', messageCount: 200 };
  const messages = Array.from({ length: 200 }, (_, i) => ({
    contents: touch && i%40 === 39 && i<160
      ? [{id:i+1,title:'Mock',posterUrl:'/mock/'+(i+1)+'.svg'}] : [],
    id: i+1, role: i%2 ? 'assistant' : 'user', text: '#' + (i+1) + ' ' + '가'.repeat(i%10 === 9 ? 1900 : 45)
  }));
  await p.route('**/*', async r => {
    const u = new URL(r.request().url()), a = u.pathname;
    if (touch && a.startsWith('/mock/')) {
      await wait(600);
      return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="120" height="180"/>'});
    }
    if (a === '/chat') return r.fulfill({ path: 'build/index.html' });
    if (/^\/static\/(js|css)\/[\w.-]+\.(css|js)$/.test(a)) return r.fulfill({ path: 'build'+a });
    if (a.endsWith('/rooms')) return r.fulfill({ json: { rooms: [room], hasMore: false } });
    if (a.endsWith('/messages')) {
      const end = Number(u.searchParams.get('before') || 201)-1;
      if (touch && end<200) await wait(350);
      return r.fulfill({ json: { room, messages: messages.slice(end-40,end), hasMore: end>40, nextBefore: end-39 } });
    }
    return r.abort();
  });
  await p.goto('http://localhost/chat?room=1');
  const items = p.locator('.chat-message'), input = p.getByRole('textbox', { name: /.+/ });
  await items.nth(39).waitFor();
  const older = p.getByRole('button', { name: '이전 메시지 더 보기' });
  const size = await older.boundingBox();
  const shifts = [];
  if (touch) {
    await input.tap();
    for (const h of [Math.floor(height*.55),height]) {
      await p.setViewportSize({width,height:h});
      await wait(200);
      const box = await input.boundingBox();
      console.log({width,h,inputY:box.y,bottom:box.y+box.height});
      assert.ok(box.y >= 0 && box.y+box.height <= h+1);
      assert.ok(await input.evaluate(e=>e===document.activeElement));
    }
    const pane = p.locator('.chat-conversation');
    await pane.evaluate(e=>e.scrollIntoView({block:'center'}));
    const rect = await pane.boundingBox();
    const client = await p.context().newCDPSession(p);
    const top = () => pane.evaluate(e=>e.scrollTop);
    const start = await top();
    for (let i=0;i<=10;i++) {
      await client.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',
        touchPoints:[{x:width/2,y:rect.y+70+i*14}]});
      await wait(35);
    }
    await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await wait(500);
    console.log({swipe:start-await top()});
    assert.ok(start-await top()>40);
  }
  for (let n=40; n<200; n+=40) {
    await older.scrollIntoViewIfNeeded();
    if (touch) await older.evaluate(e=>e.scrollIntoView({block:'center'}));
    else await older.focus();
    const y = (await items.first().boundingBox()).y;
    if (touch) await older.tap();
    else await p.keyboard.press('Enter');
    await items.nth(n+39).waitFor();
    await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const anchor = items.nth(40);
    const shift = (await anchor.boundingBox()).y-y;
    if (touch) {
      const img = items.nth(39).locator('img');
      assert.equal(await img.evaluate(e=>e.complete),false);
      await img.evaluate(e=>e.decode());
      await wait(150);
      const late = (await anchor.boundingBox()).y-y;
      console.log({width,n,shift,late});
      assert.ok(Math.abs(late)<=1);
    }
    shifts.push(shift);
    assert.ok(Math.abs(shift) <= 1, `${width}x${height} after ${n}: shifted ${shift}px`);
    const expectedFocus = n + 40 === 200 ? anchor : older;
    assert.ok(await expectedFocus.evaluate(e => e === document.activeElement),
      `${width}x${height} after ${n}: keyboard focus lost`);
  }
  assert.deepEqual((await items.allTextContents()).map(t => Number(t.match(/#(\d+)/)[1])), messages.map(m=>m.id));
  await input.focus();
  const stats = await p.evaluate(() => ({
    overflow: Math.max(document.documentElement.scrollWidth-innerWidth,
      ...Array.from(document.querySelectorAll('.chat-message,.chat-messages'), e=>e.scrollWidth-e.clientWidth)),
    focused: document.activeElement.tagName, live: document.querySelector('.chat-messages').ariaLive,
    small: Array.from(document.querySelectorAll('button,a')).filter(e=>e.offsetWidth && Math.min(e.offsetWidth,e.offsetHeight)<24).map(e=>[e.textContent,e.offsetWidth,e.offsetHeight])
  }));
  console.log({width,height, count:await items.count(), previousButtonHeight:size.height, shifts, lostPosition: shifts.filter(s=>Math.abs(s)>1).length,...stats});
  assert.equal(stats.overflow,0);
  assert.equal(stats.focused,'TEXTAREA');
  assert.equal(stats.live,'polite');
  await p.close();
}
(async () => {
  const browser = await chromium.launch({channel:'chrome',headless:true,
    args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
  try { for (const [w,h] of touch ? [[320,568],[390,844]] : [[320,568],[390,844],[390,420],[1440,900]]) await inspect(browser,w,h); }
  finally { await browser.close(); }
})();
