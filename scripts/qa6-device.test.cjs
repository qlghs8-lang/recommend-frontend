const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require(process.env.QA6_PLAYWRIGHT || path.join(process.env.USERPROFILE,
  '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const fixture = require('./qa6-device.cjs');

require('node:test')('QA6 loopback fixture, not an OS keyboard test', async t => {
  const server = fixture();
  t.after(()=>server.close());
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const origin = 'http://127.0.0.1:'+server.address().port;
  const browser = await chromium.launch({channel:'chrome',args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  t.after(()=>browser.close());
  const page = await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
  page.setDefaultTimeout(5000);
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  assert.equal((await page.request.get(origin+'/api/unknown')).status(),404);
  await page.goto(origin+'/chat?room=1');
  const input=page.locator('#chat-input');
  await input.fill('한글 확인');
  await input.press('Enter');
  assert.equal(await input.inputValue(),'한글 확인\n');
  await page.locator('.chat-send').click();
  await page.getByText('모의 수신 완료',{exact:true}).waitFor();
  await page.locator('.chat-message').filter({hasText:'한글 확인'}).waitFor();
  assert.equal(await page.evaluate(()=>window.qa6.filter(r=>r.event==='post').length),1);
  await page.reload();
  for (const count of [80,120,160,200]) {
    await page.getByText('이전 메시지 더 보기',{exact:true}).click();
    await page.waitForFunction(n=>window.qa6.some(r=>r.event==='decoded' && r.count===n),count);
  }
  const rows=await page.evaluate(()=>window.qa6.filter(r=>['added','decoded'].includes(r.event)));
  assert.equal(rows.length,8);
  assert.ok(rows.every(r=>Math.abs(r.shift)<=1));
  assert.ok(rows.at(-1).focused);
  assert.deepEqual((await page.locator('.chat-message').allTextContents()).map(s=>Number(s.match(/#(\d+)/)[1])),Array.from({length:200},(_,i)=>i+1));
});
