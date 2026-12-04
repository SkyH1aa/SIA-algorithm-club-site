// 12.4 regressions execute shipped modules against offline DOM/storage/transport fixtures.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { harness } from './test-wordlab-1130.mjs';
const page = fs.readFileSync(new URL('../public/member-works/wordlab/WordLab.html', import.meta.url), 'utf8');
assert.ok(!page.includes('html:not([data-theme="light"]) .wl-nt-'), 'OS theme fallback must respect the explicit body theme');
assert.ok(page.includes('body:not([data-theme="light"]) .wl-nt-btn'), 'notice fallback uses WordLab theme owner');
function mod(name) {
  const a = page.indexOf('/* ===== '+name+' ===== */');
  assert.ok(a >= 0, 'module retained: '+name);
  const next = page.slice(a+10).search(/\/\* ===== [a-z0-9-]+\.js ===== \*\//);
  return page.slice(a, Math.min(page.indexOf('</script>',a), next<0?Infinity:a+10+next));
}
const drain = async () => { for (let i=0;i<30;i++) await Promise.resolve(); };
const ui=mod('ng-uikit.js'), survey=mod('ng-survey.js'), admin=mod('ng-admin.js');
const u=harness(ui);
const deletion=u.ctx.wlDel({attr:'onclick',val:'\"><img src=x onerror=bad>',label:'\"><script>bad</script>',id:'\" onfocus=bad',cls:'\" onclick=bad',w:9999});
assert.ok(!deletion.includes('<img')&&!deletion.includes('<script')&&!/"\s+on(?:click|focus)=/.test(deletion));
assert.ok(deletion.includes('data-del="&quot;&gt;&lt;img')&&deletion.includes('--w:240px'));
assert.ok(!ui.includes('window.__uvDl'),'removed observer cannot recreate obsolete download UI');
assert.ok(ui.includes('<button type="button" class="uvdl-l" aria-label="下载">'));
assert.ok(ui.includes("localStorage.getItem('wordlab_wordtip') === '0'"));
// A five-second action fires only while its original element, handler and visible host are current.
function countdown() {
  const h=harness(mod('ng-squid.js')), intervals=new Map();let seq=0,fired=0,visible=true;
  h.ctx.setInterval=(fn)=>{intervals.set(++seq,fn);return seq;};h.ctx.clearInterval=id=>intervals.delete(id);
  let host;
  h.ctx.document.createElement=()=>{host=h.node();const cb=h.node(),strip=h.node();host.querySelector=s=>s==='.sq-cb'?cb:strip;host.getClientRects=()=>visible?[{}]:[];host.click=()=>host.listeners.get('click')({preventDefault(){},stopPropagation(){}});return host;};
  const el=h.node();el.textContent='删除 <img src=x>';el.onclick=()=>fired++;el.click=()=>el.onclick();
  el.parentNode={insertBefore(n){n.previousElementSibling=el;}};
  h.ctx.SQ.arm(el);
  const tick=()=>{for(const fn of [...intervals.values()])fn();};
  return {h,el,get host(){return host;},get fired(){return fired;},intervals,tick,hide(){visible=false;}};
}
const c=countdown();assert.equal(c.host.getAttribute('aria-pressed'),'false');assert.ok(!c.host.innerHTML.includes('<img'));
c.host.click();assert.equal(c.host.getAttribute('aria-pressed'),'true');for(let i=0;i<4;i++)c.tick();assert.equal(c.fired,0);c.tick();assert.equal(c.fired,1);assert.equal(c.intervals.size,0);
for(const invalidate of [c=>c.host.click(),c=>c.h.ctx.SQ.resetAll(),c=>{c.el.onclick=()=>{};},c=>{c.el.disabled=true;},c=>{c.el.isConnected=false;},c=>{c.host.isConnected=false;},c=>c.hide(),c=>c.h.events.get('pagehide')(),c=>c.h.events.get('hashchange')()]) {
  const x=countdown();x.host.click();invalidate(x);for(let i=0;i<5;i++)x.tick();assert.equal(x.fired,0,'stale/cancelled action cannot fire');assert.equal(x.host.getAttribute('aria-pressed'),'false');assert.equal(x.intervals.size,0);
}
const k=countdown();k.host.listeners.get('keydown')({key:'Enter',preventDefault(){}});assert.equal(k.host.getAttribute('aria-pressed'),'true');k.host.listeners.get('keydown')({key:'Escape',stopPropagation(){}});assert.equal(k.intervals.size,0);
// Demo is opt-in, and disabling it stops an active takeover without touching vocabulary.
const demo=harness(mod('ng-demo.js'),'',{wordlab_v1:'retained',wordlab_log:'retained'});demo.ctx.document.documentElement=demo.node();let stopped=0;demo.ctx.AI_TAKE={on:true,stop(){stopped++;}};
assert.equal(demo.ctx.WL_DEMO.on,false);demo.ctx.WL_DEMO.set(true);assert.equal(demo.storage.get('wordlab_ai_demo'),'1');demo.ctx.WL_DEMO.set(false);assert.equal(stopped,1);assert.equal(demo.storage.get('wordlab_v1'),'retained');assert.equal(demo.storage.get('wordlab_log'),'retained');assert.equal(demo.requests.length,0);
function feedback(initial={}) {
  const h=harness(survey,'window.__surveyTest={submit:submit,flush:flush,boot:boot};',initial);
  h.ctx.navigator.userAgent='offline fixture';h.ctx.document.documentElement=h.node();return h;
}
const pendingRecord={device:'synthetic',at:'2026-12-04T00:00:00Z',answers:{name:'offline'}};
const q=feedback({wordlab_fb_q:JSON.stringify([pendingRecord]),wordlab_v1:'retained',wordlab_log:'retained'});
q.ctx.__surveyTest.boot();assert.equal(q.requests.length,0,'opening the page never flushes private feedback');
q.respond(async()=>({ok:false}));await assert.rejects(q.ctx.__surveyTest.flush());assert.equal(JSON.parse(q.storage.get('wordlab_fb_q')).length,1);
q.respond(async()=>({ok:true,json:async()=>({ok:false})}));await assert.rejects(q.ctx.__surveyTest.flush());assert.equal(JSON.parse(q.storage.get('wordlab_fb_q')).length,1,'HTTP 200 without acknowledgement retains queue');
let acknowledge;q.respond(()=>new Promise(r=>{acknowledge=r;}));const retry=q.ctx.__surveyTest.flush();assert.equal(q.ctx.__surveyTest.flush(),retry,'retry is serialized');await drain();assert.equal(JSON.parse(q.storage.get('wordlab_fb_q')).length,1,'in-flight record remains durable');acknowledge({ok:true,json:async()=>({ok:true})});await retry;assert.equal(q.storage.get('wordlab_fb_q'),'[]');
q.respond(async()=>{throw new Error('offline');});assert.equal(await q.ctx.__surveyTest.submit({answers:{name:'synthetic'}}),'queued');assert.equal(JSON.parse(q.storage.get('wordlab_fb_q')).length,1);
const req=q.requests.at(-1);assert.equal(req.url,'https://wordlab-api.pages.dev/api/feedback');assert.equal(req.options.method,'POST');assert.equal(req.options.credentials,'omit');assert.equal(req.options.referrerPolicy,'no-referrer');assert.deepEqual(Object.keys(JSON.parse(req.options.body)).sort(),['answers','at','device','ua']);
assert.equal(q.storage.get('wordlab_v1'),'retained');assert.equal(q.storage.get('wordlab_log'),'retained');
const broken=feedback({wordlab_fb_q:'broken'});await assert.rejects(broken.ctx.__surveyTest.flush());assert.equal(broken.storage.get('wordlab_fb_q'),'broken');assert.equal(broken.requests.length,0);
const full=feedback({wordlab_fb_q:JSON.stringify(Array.from({length:30},()=>pendingRecord))});full.respond(async()=>({ok:false}));await assert.rejects(full.ctx.__surveyTest.submit({answers:{}}));assert.equal(JSON.parse(full.storage.get('wordlab_fb_q')).length,30,'full queue never drops earlier feedback');
const timeout=feedback();timeout.respond(()=>new Promise(()=>{}));const waiting=timeout.ctx.__surveyTest.submit({answers:{}});await drain();timeout.timers.find(t=>t.delay===12000&&!t.cleared).fn();assert.equal(await waiting,'queued');assert.equal(timeout.requests[0].options.signal.aborted,true);
// Submit's real collector and guard reject double-clicks, and preserve the form if local storage fails.
const s=feedback();const tip=s.node('svTip'),mask=s.node('svMask'),button=s.node();s.nodes.set('svTip',tip);s.nodes.set('svMask',mask);s.ctx.document.querySelector=selector=>selector==='[data-f="name"]'?{value:'synthetic'}:null;
let resolve;s.respond(()=>new Promise(r=>{resolve=r;}));const send=s.ctx.__svSubmit(button);s.ctx.__svSubmit(button);await drain();assert.equal(s.requests.length,1);assert.equal(button.disabled,true);resolve({ok:true,json:async()=>({ok:true})});await send;assert.equal(button.disabled,false);assert.ok(s.storage.has('wordlab_survey_done'));
const denied=feedback();denied.nodes.set('svTip',denied.node());denied.ctx.document.querySelector=s.ctx.document.querySelector;denied.ctx.localStorage.setItem=()=>{throw new Error('storage denied');};denied.respond(async()=>({ok:false}));await denied.ctx.__svSubmit(denied.node());assert.ok(!denied.storage.has('wordlab_survey_done'));assert.equal(denied.nodes.get('svTip').textContent,'storage denied');
// No hardcoded feedback access credential; render does not contact that API without user input.
const a=harness(admin,'window.__fbTest={render:renderFb,key:fbKey,score:fbScore};');assert.ok(a.ctx.__fbTest.key()==='','feedback has no embedded default credential');
const body=a.node();body.insertBefore=el=>{a.nodes.set(el.id,el);};for(const id of ['fbList','fbRe','fbCsv'])a.nodes.set(id,a.node(id));
a.ctx.__fbTest.render(body);assert.equal(a.nodes.get('fbAccessKey').type,'password');assert.equal(a.requests.filter(r=>r.url.includes('/api/feedback')).length,0);
a.nodes.get('fbAccessKey').value='synthetic-access';a.respond(async()=>({ok:true,json:async()=>({ok:true,items:[]})}));a.nodes.get('fbRe').onclick();await drain();assert.equal(a.requests.at(-1).options.credentials,'omit');assert.ok(!a.storage.has('wordlab_fb_key'),'typed credential is session-only');
assert.equal(a.ctx.__fbTest.score({answers:{s_ui:4,s_use:2,s_ai:4,s_rec:2}}),3);
assert.equal(a.ctx.__fbTest.score({answers:{s_ui:4,s_easy:2,s_ai:4,s_rec:2}}),3,'old rating schema is still readable');
console.log('WordLab 12.4: escaped shared deletion UI, countdown expiry/cancel/stale handler/hidden/detached/page reset/keyboard, opt-in demo, explicit durable feedback retry/ack/failure/timeout/full or corrupt queue/reentry/storage failure, session-only feedback access and rating compatibility passed (offline).');
