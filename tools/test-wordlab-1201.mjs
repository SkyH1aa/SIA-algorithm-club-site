// Offline module lifecycle regression: no real AI, HTTP, credentials or cloud writes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { harness } from './test-wordlab-1130.mjs';
const page = fs.readFileSync(new URL('../public/member-works/wordlab/WordLab.html', import.meta.url), 'utf8');
const w6Start = page.indexOf('/* ---------- W6：'), w6End = page.indexOf('/* ---------- W7：', w6Start);
assert.ok(w6Start >= 0 && w6End > w6Start, 'W6/W7 CSS boundaries retained');
const w6 = page.slice(w6Start, w6End);
assert.match(w6.slice(w6.indexOf('*/') + 2), /^\s*button\.wl-rbtn(?=[:{])/, 'W6 begins with a rule, not an orphan declaration that swallows its hover rule');
function moduleSource(name) {
  const start = page.indexOf('/* ===== '+name+' ===== */');
  const tail = page.slice(start + 10), next = tail.search(/\/\* ===== [a-z0-9-]+\.js ===== \*\//);
  assert.ok(start >= 0, 'module present: '+name);
  return page.slice(start, Math.min(page.indexOf('</script>', start), next < 0 ? Infinity : start + 10 + next));
}
const drain = async () => { for (let i=0;i<20;i++) await Promise.resolve(); };
const chat = moduleSource('ng-chat.js'), ui = moduleSource('ng-uikit.js'), admin = moduleSource('ng-admin.js');
const seam = 'window.__chatTest={stop:stopGen,image:function(){pendingImg="data:image/png;base64,fixture";}};';
function chatHarness() {
  const h = harness(chat, seam);
  for (const id of ['chatInput','chatStatus','chatSend']) h.nodes.set(id, h.node(id));
  h.nodes.get('chatSend').dataset = {};
  h.nodes.get('chatInput').value = '你好';
  h.ctx.WordLabAI={cfg:()=>({builtin:false})};
  return h;
}
// Reentry cannot enqueue a second user message or overlap requests. A late reply cannot be saved.
for (const outcome of ['late-success','abort-error','late-network-error']) {
  const h=chatHarness(); let resolve, reject, signal, calls=0;
  h.ctx.AIP={call:(_messages,opts)=>{calls++;signal=opts.signal;return new Promise((a,b)=>{resolve=a;reject=b;});}};
  const pending=h.ctx.CHAT.send();
  assert.equal(h.nodes.get('chatSend').dataset.mode,'busy');
  h.nodes.get('chatInput').value='second draft';await h.ctx.CHAT.send();
  assert.equal(calls,1);assert.equal(h.ctx.CHAT.hist().length,1);assert.equal(h.nodes.get('chatInput').value,'second draft');
  h.ctx.__chatTest.stop();assert.equal(signal.aborted,true);
  if(outcome==='late-success')resolve('late reply');else reject(Object.assign(new Error('offline'),{name:outcome==='abort-error'?'AbortError':'Error'}));
  await pending;
  assert.equal(h.ctx.CHAT.hist().length,1,'cancelled generation never saves a fake assistant reply');
  assert.equal(JSON.parse(h.storage.get('wordlab_aiHist')).length,1);
  assert.equal(h.nodes.get('chatStatus').textContent,'已停止生成。');
  assert.equal(h.nodes.get('chatSend').dataset.mode,'idle');assert.equal(h.nodes.get('chatSend').disabled,false);
  h.ctx.AIP={call:async()=> 'offline recovery reply'};await h.ctx.CHAT.send();
  assert.equal(h.ctx.CHAT.hist().at(-1).text,'offline recovery reply','new generation works after cancellation');
}
const failure=chatHarness();failure.ctx.AIP={call:async()=>{throw new Error('offline fixture');}};await failure.ctx.CHAT.send();
assert.equal(failure.ctx.CHAT.hist().at(-1).text,'出错了：offline fixture','genuine errors still display');
// Stop during local OCR, including the image-error fallback, must not start another AI call.
for(const fallback of [false,true]) {
  const h=chatHarness();let completeOCR,calls=0;
  h.storage.set('wordlab_aiVision',fallback?'vision':'ocr');h.ctx.__chatTest.image();
  h.ctx.Tesseract={recognize:()=>new Promise(r=>{completeOCR=r;})};
  h.ctx.AIP={call:async()=>{calls++;throw new Error('400 image unsupported');}};
  const pending=h.ctx.CHAT.send();await drain();assert.ok(completeOCR);
  h.ctx.__chatTest.stop();completeOCR({data:{text:'late OCR fixture'}});await pending;
  assert.equal(calls,fallback?1:0);assert.equal(h.ctx.CHAT.hist().length,1);
  assert.equal(h.nodes.get('chatSend').dataset.mode,'idle');
}
// Execute the real transport module against synthetic config/fetch and verify abort-listener cleanup.
const ai=moduleSource('ng-ai.js');
function transport() {
  const h=harness('window.WordLabAI={cfg:function(){return {key:"fixture",url:"https://fixture.invalid/chat",model:"fixture"};},setCfg:function(){}};\n'+ai);
  return h;
}
for(const mode of ['success','cancel','already-cancelled','timeout']) {
  const h=transport(), controller=new AbortController();let listeners=0;
  const signal={get aborted(){return controller.signal.aborted;},addEventListener(...args){listeners++;controller.signal.addEventListener(...args);},removeEventListener(...args){if(listeners)listeners--;controller.signal.removeEventListener(...args);}};
  h.respond(({options})=>new Promise((resolve,reject)=>{
    if(mode==='success')return resolve({ok:true,text:async()=>JSON.stringify({choices:[{message:{content:'fixture reply'}}]})});
    const abort=()=>reject(Object.assign(new Error('fixture abort'),{name:'AbortError'}));
    if(options.signal.aborted)abort();else options.signal.addEventListener('abort',abort,{once:true});
  }));
  if(mode==='already-cancelled')controller.abort();
  const pending=h.ctx.AIP.call([{role:'user',content:'synthetic'}],{signal,timeout:1234});
  if(mode==='cancel')controller.abort();if(mode==='timeout')h.timers.find(t=>t.delay===1234).fn();
  if(mode==='success')assert.equal(await pending,'fixture reply');
  else await assert.rejects(pending,mode==='timeout'?/请求超时/:/已停止生成/);
  assert.equal(listeners,0,'listener removed after request');
  assert.ok(h.timers.filter(t=>t.delay===1234).every(t=>t.cleared));
}
const adminSeam='window.__notice1201={fetch:fetchNotice,push:pushNotice,cache:noticeCache,card:renderNotice,tip:tipShow,hide:tipHide};';
const cached=JSON.stringify({items:[{id:'local',main:'preserved'}]});
const notices=harness(admin,adminSeam,{wordlab_notice_cache:cached});
const startupRequests=notices.requests.length;
assert.ok(notices.requests.every(r=>r.url==='https://wordlab-api.pages.dev/api/state?key=admin'&&(!r.options.method||r.options.method==='GET')),'startup only reads admin config');
notices.respond(async()=>({ok:true,json:async()=>({ok:true})}));
assert.equal(await notices.ctx.__notice1201.push({items:[{id:'saved'}]}),true);
const stamp=JSON.parse(notices.requests.at(-1).options.body).t;
for(const t of [stamp-1,0,undefined,'bad']) {
  notices.respond(async()=>({ok:true,json:async()=>({t,items:[{id:'stale'}]})}));
  assert.equal(await notices.ctx.__notice1201.fetch(),null,'stale/unversioned remote read cannot overwrite recent save');
  assert.equal(notices.storage.get('wordlab_notice_cache'),cached);
}
notices.respond(async()=>({ok:true,json:async()=>({t:stamp,items:[{id:'fresh'}]})}));
assert.equal((await notices.ctx.__notice1201.fetch()).items[0].id,'fresh');
assert.ok(notices.requests.slice(startupRequests).every(r=>r.url==='https://wordlab-api.pages.dev/api/state?key=notice'));
assert.ok(!admin.includes('/api/state/api/'));
assert.ok(admin.includes('正在删除并同步到云端')&&admin.includes('已删除（本机生效），云端同步失败'));
assert.ok(admin.includes("TIPL.setAttribute('role', 'tooltip')")&&admin.includes("addEventListener('focusin'"));
// Morph tests use tiny local nodes, including cleanup when a long or reduced-motion update interrupts.
const u=harness(ui,'window.__ui1201={card:cardInner,hide:hideCard};',{},'window.WLUIKIT =');
let reduced=false,rafCalls=0;u.ctx.matchMedia=()=>({matches:reduced});u.ctx.requestAnimationFrame=()=>++rafCalls;u.ctx.cancelAnimationFrame=()=>{};
const create=u.ctx.document.createElement;u.ctx.document.createElement=()=>{const n=create();n.querySelector=()=>u.node();return n;};
const el=u.node();el.textContent='old';u.ctx.WLUIKIT.morphSwap(el,'new');assert.equal(el.__gmBusy,true);assert.equal(el.getAttribute('aria-label'),'new');
u.ctx.WLUIKIT.morphSwap(el,'a'.repeat(90));assert.equal(el.__gmBusy,false);assert.equal(el.textContent,'a'.repeat(90));
el.textContent='old';el.removeAttribute('data-morph-txt');reduced=true;const before=rafCalls;u.ctx.WLUIKIT.morphSwap(el,'calm');
assert.equal(el.textContent,'calm');assert.equal(rafCalls,before,'reduced motion schedules no animation');
assert.equal(el.getAttribute('aria-label'),'calm','accessible name follows nonanimated update');
const markup=u.ctx.__ui1201.card({w:'<img src=x>',ph:'<b>',pos:'<i>',m:'<script>bad</script>'});
assert.ok(!/<(?:img|b|i|script)[ >]/.test(markup),'all card fields escaped');
assert.ok(ui.includes('cardCur === el || tipPending === el')&&ui.includes('tipPending = null;'));
assert.ok(ui.includes('#aboutModal, #quickbar')&&ui.includes("reducedMotion: 'user'"));
const morph=moduleSource('ng-morphicons.js');
assert.ok(morph.includes('MIT License')&&morph.includes('Copyright (c) 2026 Guillermo'));
assert.ok(!['fetch(','XMLHttpRequest','WebSocket','eval(','import('].some(x=>morph.includes(x)),'morph library has no external execution/network path');
// Compile in isolation without logging bundled source on failure.
try { new vm.Script(morph); } catch { throw new Error('morph library syntax invalid; source withheld'); }
console.log('WordLab 1201: stop/reentry/late reply/OCR/restart, transport abort cleanup, stale notice guard, escaped cards, interrupted/reduced-motion morph, W6 CSS boundary, endpoint and license regressions passed (offline).');