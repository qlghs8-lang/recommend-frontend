const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../build');
const room = { id: 1, title: 'QA6 합성 대화', messageCount: 200 };
const history = Array.from({length: 200}, (_, i) => ({
  id: i+1, role: i%2 ? 'assistant' : 'user',
  text: '#' + (i+1) + ' ' + '가'.repeat(i%10 === 9 ? 1900 : 45),
  contents: i%40 === 39 && i<160 ? [{id:i+1,title:'Mock',posterUrl:'/mock/'+(i+1)+'.svg'}] : []
}));

function fixture() {
  const index = fs.readFileSync(path.join(root,'index.html'),'utf8')
    .replace('<head>', '<head><script src="/probe.js"></script>');
  return http.createServer(async (req,res) => {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self' data:; form-action 'none'; frame-ancestors 'none'; base-uri 'none'");
    const send = (type,body) => {
      res.setHeader('Content-Type',type+'; charset=utf-8');
      res.end(body);
    };
    const json = value => send('application/json',JSON.stringify(value));
    const host = '127.0.0.1:'+req.socket.localPort;
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://'+host))
      return res.writeHead(403).end();
    try {
      const url = new URL(req.url,'http://'+host);
      const route = url.pathname;
      if (req.method === 'GET') {
        if (route === '/chat') return send('text/html',index);
        if (route === '/probe.js') return send('application/javascript',fs.readFileSync(path.join(__dirname,'qa6-probe.js')));
        if (/^\/static\/(js|css)\/[\w.-]+\.(js|css)$/.test(route))
          return send(route.endsWith('.js')?'application/javascript':'text/css',fs.readFileSync(root+route));
        if (/^\/mock\/\d+\.svg$/.test(route))
          return setTimeout(()=>send('image/svg+xml','<svg xmlns="http://www.w3.org/2000/svg" width="120" height="180"><rect width="120" height="180" fill="teal"/></svg>'),600);
        if (route === '/api/chat/rooms') return json({rooms:[room],hasMore:false});
        if (route === '/api/chat/rooms/1/messages') {
          const end = Number(url.searchParams.get('before') || 201)-1;
          if (![40,80,120,160,200].includes(end)) return res.writeHead(400).end();
          return setTimeout(()=>json({room,messages:history.slice(end-40,end),hasMore:end>40,nextBefore:end-39}),end===200?0:350);
        }
      }
      const stream = route.match(/^\/api\/chat\/rooms\/1\/streams\/([a-f0-9-]{36})$/);
      if (req.method === 'POST' && stream) {
        let body = '';
        req.setEncoding('utf8');
        for await (const part of req) {
          body += part;
          if (body.length>16384) return res.writeHead(413).end();
        }
        const {message} = JSON.parse(body);
        if (typeof message !== 'string' || message.length>2000) return res.writeHead(400).end();
        const messages = [{id:stream[1]+'u',role:'user',text:message},
          {id:stream[1]+'a',role:'assistant',text:'모의 수신 완료'}];
        const event = (name,data) => 'event: '+name+'\ndata: '+JSON.stringify(data)+'\n\n';
        return send('text/event-stream',event('started',{requestId:stream[1]})+event('completed',{room,messages}));
      }
      res.writeHead(404).end();
    } catch { res.writeHead(400).end(); }
  });
}
module.exports = fixture;
if (require.main === module) fixture().listen(46126,'127.0.0.1',()=>console.log('QA6 http://127.0.0.1:46126/chat?room=1'));
