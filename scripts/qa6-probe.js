// Loaded before React on the dedicated QA origin only. No typed content in traces.
(() => {
  localStorage.setItem('token','synthetic');
  const trace = window.qa6 = [];
  const vv = window.visualViewport;
  let sends = 0;
  function record(event, anchor, y) {
    const box = document.querySelector('#chat-input')?.getBoundingClientRect();
    const top = vv?.offsetTop ?? 0;
    const height = vv?.height ?? innerHeight;
    const active = document.activeElement;
    const row = {ms:Math.round(performance.now()),event,sends,layout:innerHeight,top,height,
      scale:vv?.scale,scrollY,pane:document.querySelector('.chat-conversation')?.scrollTop,
      focus:active?.id || active?.className || active?.tagName,
      count:document.querySelectorAll('.chat-message').length,
      above:box && box.top-top,below:box && top+height-box.bottom,
      shift:anchor && anchor.getBoundingClientRect().top-top-y,
      focused:anchor && active===anchor};
    trace.push(row);
    if (trace.length>500) trace.shift();
    const meter = document.querySelector('#qa6-meter');
    if (meter) meter.textContent = 'QA6 '+event+' '+row.count+' ↑'+Math.round(row.above)+' ↓'+Math.round(row.below)+' POST '+sends;
  }
  document.addEventListener('DOMContentLoaded',()=>{
    const meter = document.createElement('div');
    meter.id='qa6-meter';
    meter.style.cssText='position:fixed;top:0;left:0;background:black;color:white;font:11px monospace;pointer-events:none;z-index:99999';
    document.body.append(meter);
  });
  for (const name of ['compositionstart','compositionend','keydown','focusin','focusout','touchend','resize']) {
    window.addEventListener(name,e=>{
      if (name==='keydown' && e.key!=='Enter') return;
      record(name+(e.isComposing?' composing':''));
      if (name==='touchend') setTimeout(()=>record('coast'),300);
    },true);
  }
  for (const name of ['resize','scroll']) {
    let timer;
    vv?.addEventListener(name,()=>{
      record('vv-'+name);
      clearTimeout(timer);
      timer=setTimeout(()=>record('settled'),500);
    });
  }
  document.addEventListener('click',e=>{
    if (e.target.closest('button')?.textContent.trim()!=='이전 메시지 더 보기') return;
    const anchor=document.querySelector('.chat-message');
    const y=anchor.getBoundingClientRect().top-(vv?.offsetTop??0);
    record('before',anchor,y);
    const observer=new MutationObserver(()=>{
      if (document.querySelector('.chat-message')===anchor) return;
      observer.disconnect();
      requestAnimationFrame(()=>requestAnimationFrame(()=>record('added',anchor,y)));
      const img=anchor.previousElementSibling?.querySelector('img');
      img?.decode().then(()=>setTimeout(()=>record('decoded',anchor,y),150),()=>record('decode-error'));
    });
    observer.observe(anchor.parentElement,{childList:true});
    setTimeout(()=>observer.disconnect(),5000);
  },true);
  function local(url) {
    const u=new URL(url,location.href);
    if (!u.pathname.startsWith('/api/chat/')) throw Error('QA6 blocked');
    return u.pathname+u.search;
  }
  const open=XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open=function(method,url,...rest) {
    return open.call(this,method,local(url),...rest);
  };
  const request=window.fetch;
  window.fetch=(url,options)=>{
    const route=local(url);
    if (options?.method==='POST') { sends++; record('post'); }
    return request(route,options);
  };
})();
