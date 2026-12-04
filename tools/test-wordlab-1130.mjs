// 1130 offline regression. No real HTTP, AI, browser storage or cloud writes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const page = fs.readFileSync(new URL('../public/member-works/wordlab/WordLab.html', import.meta.url), 'utf8');
function moduleSource(name, next) {
  const a = page.indexOf('/* ===== '+name+' ===== */');
  const following = page.slice(a + 10).search(/\/\* ===== [a-z0-9-]+\.js ===== \*\//);
  const b = next ? page.indexOf('/* ===== '+next+' ===== */', a) : Math.min(page.indexOf('</script>', a), following < 0 ? Infinity : a + 10 + following);
  assert.ok(a >= 0 && b > a, 'module boundary: '+name);
  return page.slice(a,b);
}
const notice = moduleSource('ng-notice.js','ng-admin.js');
const admin = moduleSource('ng-admin.js','ng-log.js');
const uikit = moduleSource('ng-uikit.js');
// Keep the local theme repair separate from the author's dynamic stylesheet.
const controlsCss = page.slice(page.indexOf('/* Public-site accessibility and small-screen bounds for the new controls. */'), page.indexOf('<script id="ng-bundle">'));
assert.ok(controlsCss.includes('body[data-theme="dark"] .wl-nt-box,body[data-theme="dark"] .ad-box{--ink:var(--txt,'), 'dark dialog text must not use the legacy surface-valued --ink');
assert.ok(controlsCss.includes('--panel-2:var(--panel2,'), 'admin inputs inherit the real themed surface');
assert.ok(controlsCss.includes('body[data-theme="dark"] .ad-box .ad-btn:not(.ghost):not(.danger)'), 'dark filled buttons keep contrasting text');
const drain = async () => { for(let i=0;i<20;i++) await Promise.resolve(); };
export function harness(source, seam = '', initial = {}, seamAnchor = '') {
  const storage = new Map(Object.entries(initial)), nodes = new Map(), timers = [], requests = [], events = new Map();
  const persist = { getItem:k=>storage.get(k)??null, setItem:(k,v)=>storage.set(k,String(v)), removeItem:k=>storage.delete(k) };
  function node(id='') {
    const classes = new Set();
    const n = { id, style:{}, textContent:'', innerHTML:'', isConnected:true, attrs:new Map(), parentNode:null,
      className:'', offsetWidth:180, offsetHeight:50,
      classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x),toggle:(x,on)=>on?classes.add(x):classes.delete(x)},
      setAttribute(k,v) { this.attrs.set(k,String(v)); }, getAttribute(k) { return this.attrs.get(k)??null; }, removeAttribute(k){this.attrs.delete(k);},
      appendChild(c){ c.parentNode=this; if(c.id) nodes.set(c.id,c); return c; },
      contains(c){return !!c && [...nodes.values()].includes(c);},
      querySelector(s){if(s[0]==='#') {const id=s.slice(1); if(!nodes.has(id)) nodes.set(id,node(id)); return nodes.get(id);} return null;},
      querySelectorAll(){return [];},
      addEventListener(k,fn){this.listeners??=new Map(); this.listeners.set(k,fn);},
      focus(){ctx.document.activeElement=this;},
      getBoundingClientRect(){return {left:10,top:80,bottom:110,width:80};}
    };
    return n;
  }
  let responder = () => Promise.resolve({ok:true,json:async()=>({items:[]})});
  const ctx = { localStorage:persist, sessionStorage:persist, AbortController, console:{log(){},warn(){},error(){}},
    document:{readyState:'loading',getElementById:id=>nodes.get(id)||null,querySelector:()=>null,querySelectorAll:()=>[],
      createElement:()=>node(), addEventListener:(k,fn)=>events.set('doc:'+k,fn),activeElement:null},
    navigator:{}, location:{reload(){}}, innerWidth:390, innerHeight:844,
    MutationObserver:class { observe(){} disconnect(){} },
    setTimeout(fn,delay){const t={fn,delay,cleared:false};timers.push(t);return timers.length;},
    clearTimeout(id){if(timers[id-1])timers[id-1].cleared=true;},
    setInterval(){return 1;},clearInterval(){},
    addEventListener:(k,fn)=>events.set(k,fn),
    fetch(url,options={}){const r={url,options};requests.push(r);return responder(r);},
    getComputedStyle:()=>({display:'block'}),confirm:()=>true };
  ctx.window=ctx; ctx.document.body=node('body'); ctx.document.head=node('head');
  vm.createContext(ctx);
  // UI-kit now has independent Uiverse IIFEs after its original closure.
  const anchor = seamAnchor ? source.indexOf(seamAnchor) : -1;
  assert.ok(!seamAnchor || anchor >= 0, 'fixture seam anchor retained');
  const close=seamAnchor ? source.indexOf('})();', anchor) : source.lastIndexOf('})();');
  try{vm.runInContext(source.slice(0,close)+seam+'\n'+source.slice(close),ctx);}catch(e){
    const detail = /^(?:[\w.$]+ is not (?:defined|a function)|Unexpected token '[;}]')$/.test(e.message) ? ': '+e.message : '';
    throw new Error('1130 fixture initialization failed ('+e.name+')'+detail+'; source withheld');
  }
  return {ctx,storage,nodes,timers,requests,events,node,respond:fn=>{responder=fn;}};
}

const notices=harness(notice, '', {wordlab_v1:'[{"w":"kept"}]',wordlab_log:'[{"n":2}]'});
assert.deepEqual(JSON.parse(JSON.stringify(notices.ctx.WLNOTICE.seen())),[]);
notices.ctx.WLNOTICE.markSeen('notice-a');
notices.ctx.WLNOTICE.markSeen('notice-a');
assert.equal(notices.storage.get('wordlab_notice_seen'),'["notice-a"]');
assert.equal(harness(notice).ctx.WLNOTICE.seen().length,0,'dismissal is device-local');
assert.equal(notices.requests.length,0,'dismissal never uploads');
assert.equal(notices.storage.get('wordlab_v1'),'[{"w":"kept"}]');
assert.equal(notices.storage.get('wordlab_log'),'[{"n":2}]');
notices.respond(async()=>({ok:true,json:async()=>({items:[{id:'old',at:1},{id:'new',at:2},{id:'off',on:false},null,{id:3}]})}));
assert.deepEqual(JSON.parse(JSON.stringify(await notices.ctx.WLNOTICE.fetchList())).map(n=>n.id),['new','old']);
assert.equal(notices.requests.at(-1).url,'https://wordlab-api.pages.dev/api/state?key=notice');
for(const value of ['null','{}','"bad"','{bad']) assert.equal(harness(notice,'',{wordlab_notice_seen:value}).ctx.WLNOTICE.seen().length,0);
for(const respond of [async()=>({ok:false}),async()=>{throw new Error('offline');},async()=>({ok:true,json:async()=>{throw new Error('bad JSON');}})]) {
  notices.respond(respond);assert.equal((await notices.ctx.WLNOTICE.fetchList()).length,0);
}
const bounded=harness(notice);let late;
bounded.respond(()=>new Promise(r=>{late=r;}));
const wait=bounded.ctx.WLNOTICE.fetchList();
bounded.timers.find(t=>t.delay===10000&&!t.cleared).fn();
assert.equal((await wait).length,0);
assert.equal(bounded.requests[0].options.signal.aborted,true);
late({ok:true,json:async()=>({items:[{id:'late'}]})});await drain();
assert.equal(bounded.storage.size,0,'late client read has no storage effects');
// Preview button deliberately never records a real dismissal; text is not interpreted as HTML.
notices.ctx.WLNOTICE.show([{id:'preview',main:'<img src=x>',sub:'safe'}],{preview:true});
assert.equal(notices.nodes.get('wnMain').textContent,'<img src=x>');
assert.equal(notices.nodes.get('wnNever').style.display,'none');
notices.nodes.get('wnNever').listeners.get('click')();
assert.equal(notices.storage.get('wordlab_notice_seen'),'["notice-a"]');
notices.ctx.WLNOTICE.show([{id:'locked',main:'notice',closable:false}]);
notices.nodes.get('wnNever').listeners.get('click')();
assert.equal(notices.storage.get('wordlab_notice_seen'),'["notice-a"]','non-dismissible items cannot be marked via a hidden button');

const adminSeam='window.__noticeTest={fetch:fetchNotice,push:pushNotice,cache:noticeCache,render:renderNotice,tab:function(){TAB="notice";}};';
const cached=JSON.stringify({items:[{id:'local',main:'kept'}]});
for(const responder of [async()=>({ok:false}),async()=>({ok:true,json:async()=>({})}),async()=>{throw new Error('offline');}]) {
  const h=harness(admin,adminSeam,{wordlab_notice_cache:cached});h.respond(responder);
  assert.equal(await h.ctx.__noticeTest.fetch(),null);
  assert.equal(h.storage.get('wordlab_notice_cache'),cached,'failed read preserves cached notices');
  assert.equal(await h.ctx.__noticeTest.push({items:[]}),false);
}
const adminOk=harness(admin,adminSeam,{wordlab_notice_cache:cached});
adminOk.respond(async()=>({ok:true,json:async()=>({items:[{id:'remote'}]})}));
assert.equal((await adminOk.ctx.__noticeTest.fetch()).items[0].id,'remote');
assert.equal(JSON.parse(adminOk.storage.get('wordlab_notice_cache')).items[0].id,'remote');
adminOk.respond(async()=>({ok:true,json:async()=>({ok:true})}));
assert.equal(await adminOk.ctx.__noticeTest.push({items:[{id:'saved'}]}),true);
const put=adminOk.requests.at(-1);
assert.equal(put.url,'https://wordlab-api.pages.dev/api/state?key=notice');
assert.equal(put.options.method,'PUT');
assert.deepEqual(Object.keys(put.options.headers),['content-type']);
assert.deepEqual(JSON.parse(put.options.body).items,[{id:'saved'}]);
for(const kind of ['fetch','push']) {
  const h=harness(admin,adminSeam,{wordlab_notice_cache:cached});let release;
  h.respond(()=>new Promise(r=>{release=r;}));
  const promise=h.ctx.__noticeTest[kind]({items:[]});
  const timer=h.timers.find(t=>t.delay===(kind==='fetch'?10000:15000)&&!t.cleared);assert.ok(timer);timer.fn();
  assert.equal(await promise,kind==='fetch'?null:false);
  assert.equal(h.requests.find(r=>r.url.endsWith('?key=notice')).options.signal.aborted,true);
  release({ok:true,json:async()=>({ok:true,items:[{id:'late'}]})});await drain();
  assert.equal(h.storage.get('wordlab_notice_cache'),cached,'late admin response ignored');
}
// Creating then cancelling must not leave a blank publishable record.
// 12.4 notice rows use the real shared wlDel helper; do not replace it with a test stub.
const editor=harness(uikit+'\n'+admin,adminSeam,{wordlab_notice_cache:cached});
editor.ctx.__noticeTest.tab();const body=editor.node('adBody');
for(const id of ['adNewNotice','adPullNotice','adPushNotice','anSave','anPrev','anCancel','anMain','anTitle','anSub','anClose','anOn']) editor.nodes.set(id,editor.node(id));
editor.respond(async()=>({ok:false}));editor.ctx.__noticeTest.render(body);await drain();
editor.nodes.get('adNewNotice').onclick();editor.nodes.get('anCancel').onclick();
assert.equal(JSON.parse(editor.storage.get('wordlab_notice_cache')).items.length,1);
assert.equal(editor.requests.filter(r=>r.options.method==='PUT').length,0);
assert.ok(admin.includes('请先保存或取消当前编辑'));
assert.ok(admin.includes('WLNOTICE.show([o], { preview: true })'));

const uiSeam='window.__uikitTest={html:wordTipHtml,bank:bank};';
const ui=harness(uikit,uiSeam,{wordlab_v1:JSON.stringify([{w:'constructor',m:'meaning'}])},'window.WLUIKIT =');
const malicious={w:'<img src=x>',ph:'<b>',pos:'<i>',m:'<script>bad</script>',ex:'<img src=y>'};
const tip=ui.ctx.__uikitTest.html(malicious);
assert.ok(!tip.includes('<img')&&!tip.includes('<script>')&&!tip.includes('<b>')&&!tip.includes('<i>'),'all imported vocabulary fields escaped');
assert.ok(tip.includes('&lt;img'));
assert.equal(Object.getPrototypeOf(ui.ctx.__uikitTest.bank()),null);
assert.equal(ui.ctx.__uikitTest.bank().constructor.w,'constructor','opaque word names use own properties');
assert.equal(Object.keys(harness(uikit,uiSeam,{wordlab_v1:'{}'},'window.WLUIKIT =').ctx.__uikitTest.bank()).length,0);
assert.ok(uikit.includes('var it = bank()[norm(el.textContent)]'),'hover refreshes vocabulary after course changes');
const parent=ui.node(),sfx=ui.node('sfxBtn');sfx.parentNode=parent;
parent.insertBefore=function(n){this.appendChild(n);};
ui.nodes.set('sfxBtn',sfx);ui.ctx.sfxOn=false;sfx.click=()=>{ui.ctx.sfxOn=!ui.ctx.sfxOn;};
assert.equal(ui.ctx.WLUIKIT.replaceSfx(),true);
assert.equal(ui.ctx.WLUIKIT.replaceSfx(),true,'repeated boot is idempotent');
const check=ui.nodes.get('wlSfxChk');check.listeners.get('change')();assert.equal(check.checked,true);
check.listeners.get('change')();assert.equal(check.checked,false,'reflect runtime state even when storage is locked');
assert.equal(ui.storage.get('wordlab_sfx'),undefined);
const about=ui.node('aboutBtn');about.parentNode=parent;ui.nodes.set('aboutBtn',about);
assert.equal(ui.ctx.WLUIKIT.addLogout(),true);assert.equal(ui.ctx.WLUIKIT.addLogout(),true);
ui.storage.set('wordlab_session','synthetic');ui.storage.set('wordlab_v1','retained');ui.storage.set('wordlab_log','retained');
parent.querySelector=()=>null;
const logout=[...ui.nodes.values()].find(n=>n.id==='wlLogout');
assert.ok(logout);logout.listeners.get('click')();
assert.equal(ui.storage.get('wordlab_session'),undefined);
assert.equal(ui.storage.get('wordlab_v1'),'retained');assert.equal(ui.storage.get('wordlab_log'),'retained');
assert.equal(ui.requests.length,0,'UI controls never upload');
console.log('WordLab 1130: local notice dismissal/preview, request deadlines/failure/late responses, correct endpoints, draft cancellation, escaped refreshed word tips, idempotent sound controls and session-only logout passed (offline).');
