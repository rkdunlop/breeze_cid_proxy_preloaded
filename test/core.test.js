'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { normalizePhone, candidate, decodeSnapshot, HOUR, validName } = require('../lib/cache');
const { createStore } = require('../lib/snapshotStore');
const { createService } = require('../lib/refreshService');
const { createMetrics, createLogger } = require('../lib/logger');
const { config } = require('../lib/config');
const { authorize } = require('../app');

const base = Date.parse('2027-01-01T18:00:00Z');
const person = (name='Synthetic',phone='6315550100') => ({first_name:name,last_name:'Person',details:{details:{mobile:phone}}});
const key = '16315550100', other = '16315550101';
const settings = {refreshMs:6*HOUR, freshMs:6.25*HOUR,maxAgeMs:24*HOUR,shrinkFraction:.25};
const fixture = (options={}) => {
  let time=base, saved=null, fetch=async()=>[person()], timer, stopped=false;
  const logs=[];
  const store=options.store || {load:async()=>({snapshot:options.snapshot||null,source:options.snapshot?'disk':null}),save:async(s)=>{saved=s;}};
  const service=createService({settings,store,fetchPeople:(signal)=>fetch(signal),now:()=>time,random:()=>0,
    log:(...a)=>logs.push(a),setTimer:(fn,ms)=>{timer={fn,ms};return timer;},clearTimer:()=>{stopped=true;}});
  return {service,logs,advance:(ms)=>{time+=ms;},setFetch:(f)=>{fetch=f;},saved:()=>saved,timer:()=>timer,stopped:()=>stopped};
};
test('normalize NANP variants and reject invalid input',()=>{
  for(const n of ['6315550100','+1 (631) 555-0100','16315550100'])assert.equal(normalizePhone(n),key);
  assert.equal(normalizePhone('+442079460123'),'442079460123');
  for(const n of ['','bad1234567','123','1234567890123456','1234567\nX','++1234567890'])assert.equal(normalizePhone(n),null);
});
test('names validate safely for FreePBX',()=>{
  assert(validName('Élodie Person')); for(const n of ['', '123','1e2','{oops','[oops','<html','Name\nTwo','x'.repeat(257)])assert(!validName(n),n);
});
test('deduplication, global count and legacy collision precedence',()=>{
  const p=person();p.details.details.home='(631) 555-0100';
  const s=candidate([p,person('Second')],base);
  assert.equal(s.entries[key].name,'Second Person');
  assert.deepEqual(s.counts,{people:2,assignments:2,collisions:1,unique:1,skippedInvalidPhoneFields:0});
  assert(Object.isFrozen(s.entries));
});
test('malformed, empty and shrink candidates fail atomically',()=>{
  assert.throws(()=>candidate([person(),{}],base),/INVALID_PAYLOAD/);
  assert.throws(()=>candidate([],base),/EMPTY/);
  assert.throws(()=>candidate([person()],base,10),/SHRINK_GUARD/);
});
test('legacy cache retains original fetch date and validates all entries',()=>{
  const data=JSON.stringify({savedAt:new Date(base).toISOString(),entries:{[key]:{name:'Synthetic Person'}}});
  const s=decodeSnapshot(data,base+HOUR);assert.equal(s.sourceFetchedAt,base);assert(s.legacy);
  for(const raw of ['null','{}','{"version":2,"entries":{}}',data.replace(String(base),'foo'),'{"savedAt":"2030-01-01","entries":{"16315550100":{"name":"X"}}}'].filter(x=>x!==data)){
    assert.throws(()=>decodeSnapshot(raw,base));
  }
});
test('disk writes are complete and preserve previous validated backup',async(t)=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'cid-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const file=path.join(dir,'cache.json');const store=createStore(file,{now:()=>base+100});
  await store.save(candidate([person()],base));await store.save(candidate([person('New','6315550101')],base+50));
  assert.equal((await store.load()).snapshot.entries[other].name,'New Person');
  await fs.writeFile(file,'broken');
  const result=await store.load();assert.equal(result.source,'backup');assert.equal(result.snapshot.entries[key].name,'Synthetic Person');
});
test('failed primary rename leaves old file intact and cleans temporary file',async(t)=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'cid-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const file=path.join(dir,'cache.json');const store=createStore(file,{now:()=>base+100});
  await store.save(candidate([person()],base));
  const original=await fs.readFile(file,'utf8');
  const io={...fs,rename:async(src,dst)=>{if(dst===file)throw Object.assign(new Error('denied'),{code:'EACCES'});return fs.rename(src,dst);}};
  await assert.rejects(createStore(file,{io,now:()=>base+100}).save(candidate([person('New')],base+50)));
  assert.equal(await fs.readFile(file,'utf8'),original);
  assert(!(await fs.readdir(dir)).some(x=>x.includes('.tmp-')));
});
test('cold outage stays alive; subsequent successful refresh restores readiness',async()=>{
  const f=fixture();await f.service.restore();
  assert.equal(f.service.state().status,'starting');assert.equal(f.service.lookup(key).outcome,'unavailable');
  f.setFetch(async()=>{throw new Error('secret fake token');});assert.equal((await f.service.refresh()).outcome,'failure');
  assert.equal(f.service.state().status,'degraded');assert.equal(f.service.state().usable,false);
  assert.equal(f.timer().ms,60000);assert(!JSON.stringify(f.logs).includes('secret fake token'));
  f.setFetch(async()=>[person()]);await f.service.refresh();
  assert.equal(f.service.lookup(key).outcome,'hit');assert.equal(f.service.lookup(other).outcome,'miss');assert(f.service.state().usable);
});
test('legacy disk restore in outage preserves hit without confirmed misses',async()=>{
  const s=decodeSnapshot(JSON.stringify({savedAt:new Date(base).toISOString(),entries:{[key]:{name:'Synthetic Person'}}}),base);
  const f=fixture({snapshot:s});await f.service.restore();f.setFetch(async()=>{throw Error('offline');});await f.service.refresh();
  assert.equal(f.service.lookup(key).outcome,'hit');assert.equal(f.service.lookup(other).outcome,'unavailable');assert(f.service.state().usable);
  f.advance(24*HOUR);assert.equal(f.service.lookup(key).outcome,'unavailable');assert.equal(f.service.state().cacheSize,0);
});
test('freshness exact boundary and age limit',async()=>{
  const f=fixture();await f.service.refresh();
  f.advance(settings.freshMs);assert.equal(f.service.lookup(other).outcome,'miss');
  f.advance(1);assert.equal(f.service.lookup(other).outcome,'unavailable');assert.equal(f.service.lookup(key).outcome,'hit');
  f.advance(settings.maxAgeMs-settings.freshMs-1);assert.equal(f.service.lookup(key).outcome,'unavailable');assert(!f.service.state().usable);
});
test('successful snapshot removes old phone; malformed candidate leaves snapshot untouched',async()=>{
  const f=fixture();await f.service.refresh();const prior=f.saved();
  f.setFetch(async()=>[person('Changed','6315550101'),{}]);assert.equal((await f.service.refresh()).error,'INVALID_PAYLOAD');
  assert.equal(f.service.lookup(key).name,'Synthetic Person');assert.equal(f.saved(),prior);
  f.setFetch(async()=>[person('Changed','6315550101')]);await f.service.refresh();
  assert.equal(f.service.lookup(key).outcome,'miss');assert.equal(f.service.lookup(other).name,'Changed Person');
});
test('single flight protects old snapshot while fetch is pending',async()=>{
  const f=fixture();await f.service.refresh();
  let resolve;f.setFetch(()=>new Promise(r=>{resolve=r;}));const refresh=f.service.refresh();await Promise.resolve();
  assert.equal((await f.service.refresh()).outcome,'busy');assert.equal(f.service.lookup(key).name,'Synthetic Person');
  resolve([person('New')]);await refresh;assert.equal(f.service.lookup(key).name,'New Person');
});
test('disk-only error leaves fresh in-memory snapshot ready with truthful outcome',async()=>{
  const f=fixture({store:{load:async()=>({snapshot:null}),save:async()=>{throw Error('secret disk path');}}});
  const result=await f.service.refresh();assert.equal(result.persisted,false);
  assert.equal(f.service.state().persistenceStatus,'failed');assert.equal(f.service.state().status,'degraded');assert.equal(f.service.state().lastPersistedAt,null);
  assert.equal(f.service.lookup(other).outcome,'miss');assert(!JSON.stringify(f.logs).includes('secret disk path'));
});
test('rate limit respects retry-after; stop cancels scheduler',async()=>{
  const f=fixture();f.setFetch(async()=>{throw {response:{status:429,headers:{'retry-after':'600'}}};});
  assert.equal((await f.service.refresh()).error,'RATE_LIMITED');assert.equal(f.timer().ms,600000);
  await f.service.stop();assert(f.stopped());assert.equal((await f.service.refresh()).outcome,'unavailable');
});
test('configuration validation and admin security',()=>{
  assert.throws(()=>config({}),/INVALID_BREEZE_CONFIG/);
  const c=config({BREEZE_SUBDOMAIN:'example',BREEZE_API_KEY:'test'});
  assert.equal(c.port,3000);assert.equal(c.maxAgeMs,24*HOUR);
  const token='x'.repeat(40), cfg={adminToken:token};
  const req=(address,value)=>({socket:{remoteAddress:address},get:()=>value});
  assert.equal(authorize(req('127.0.0.1','Bearer '+token),cfg,false),404);
  assert.equal(authorize(req('192.0.2.5','Bearer '+token),cfg,true),403);
  assert.equal(authorize(req('127.0.0.1','Bearer wrong'),cfg,true),401);
  assert.equal(authorize(req('::ffff:127.0.0.1','Bearer '+token),cfg,true),200);
});
test('metrics counters, bounded buckets and structured UTC log',()=>{
  const m=createMetrics();assert.equal(m.snapshot().hitRate,null);
  m.record('hit',.4,base);m.record('miss',2,base);m.record('unavailable',10,base);
  assert.equal(m.snapshot().hitRate,.5);assert.equal(m.snapshot().total,3);assert.equal(m.snapshot().latencyBucketsMs.length,10);
  let line;createLogger({now:()=>base,out:(v)=>line=v})('info','lookup',{outcome:'hit'});
  assert.deepEqual(JSON.parse(line),{ts:new Date(base).toISOString(),level:'info',event:'lookup',outcome:'hit'});
});
test('restore original age of versioned cache after restart',async()=>{
  const f=fixture({snapshot:candidate([person()],base-HOUR)});await f.service.restore();
  assert.equal(f.service.state().cacheAgeSeconds,3600);assert.equal(f.service.lookup(key).outcome,'hit');
});
test('invalid primary without backup returns no snapshot',async(t)=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'cid-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const file=path.join(dir,'cache.json');await fs.writeFile(file,'invalid');
  const r=await createStore(file,{now:()=>base}).load();
  assert.equal(r.snapshot,null);assert(r.primaryInvalid);
});
test('upstream failures classified without request headers or URL',async()=>{
  for (const [err,code] of [[{code:'ETIMEDOUT'},'TIMEOUT'],[{response:{status:401}},'UPSTREAM_AUTH'],[{response:{status:500}},'UPSTREAM_HTTP'],[{code:'ENOTFOUND'},'NETWORK']]){
    const f=fixture();f.setFetch(async()=>{throw err;});
    assert.equal((await f.service.refresh()).error,code);
  }
});
test('no timer overlap and exponential retry cap',async()=>{
  const f=fixture();f.setFetch(async()=>{throw Error('offline');});
  for(const expected of [60000,120000,300000,600000,900000,900000]){
    await f.service.refresh();assert.equal(f.timer().ms,expected);
  }
  f.setFetch(async()=>[person()]);await f.service.refresh();assert.equal(f.timer().ms,settings.refreshMs);
  assert.equal(f.service.state().consecutiveFailures,0);
});
test('expired disk is not served even if upstream fails',async()=>{
  const f=fixture({snapshot:candidate([person()],base-24*HOUR)});await f.service.restore();
  f.setFetch(async()=>{throw Error('offline');});await f.service.refresh();
  assert.equal(f.service.lookup(key).outcome,'unavailable');assert(!f.service.state().usable);
});
test('cutover during persistence leaves all lookups using one candidate',async()=>{
  let resolve;const f=fixture({store:{load:async()=>({snapshot:null}),save:()=>new Promise(r=>{resolve=r;})}});
  f.setFetch(async()=>[person(),person('Second','6315550101')]);
  const refresh=f.service.refresh();await Promise.resolve();await Promise.resolve();
  assert.equal(f.service.lookup(key).outcome,'hit');assert.equal(f.service.lookup(other).outcome,'hit');
  resolve();await refresh;
});
test('disk retry persists the same snapshot without another API request',async()=>{
  let writes=0,fetches=0;const timers=[];
  const f=createService({settings,now:()=>base,random:()=>0,
    store:{load:async()=>({snapshot:null}),save:async()=>{if(++writes===1)throw Error('disk');}},
    fetchPeople:async()=>{fetches++;return [person()];},
    setTimer:(fn,ms)=>{const t={fn,ms};timers.push(t);return t;},clearTimer:()=>{}});
  await f.refresh();assert.equal(f.state().persistenceStatus,'failed');
  timers.find(t=>t.ms===60000).fn();await Promise.resolve();await Promise.resolve();await Promise.resolve();
  assert.equal(f.state().persistenceStatus,'ok');assert.equal(fetches,1);assert.equal(writes,2);await f.stop();
});
test('backup restore with no live refresh is conservative about unknown numbers',async()=>{
  const f=fixture({store:{load:async()=>({snapshot:candidate([person()],base),source:'backup',primaryInvalid:true}),save:async()=>{}}});
  await f.service.restore();assert.equal(f.service.lookup(key).outcome,'hit');assert.equal(f.service.lookup(other).outcome,'unavailable');
});

test('malformed phone strings are skipped and other valid contact fields survive',()=>{
  const a=person();a.details.details.home='---';a.details.details.work='631-555-0102 ext 12345';
  const b=person('Other','6315550101');b.details.details.home='( )';
  const c=person('Placeholder','');c.details.details.home='-';c.details.details.work='...';
  const s=candidate([a,b,c],base);
  assert.deepEqual(s.counts,{people:3,assignments:2,collisions:0,unique:2,skippedInvalidPhoneFields:5});
  assert.equal(s.entries[key].name,'Synthetic Person');
  assert.equal(s.entries[other].name,'Other Person');
  assert.equal(s.entries['631555010212345'],undefined);
});
test('unexpected phone field types remain invalid payloads',()=>{
  for(const raw of [true,{},[],NaN,-1,1.5]){
    const p=person();p.details.details.home=raw;
    assert.throws(()=>candidate([p],base),/INVALID_PAYLOAD/);
  }
});
test('skipped malformed phones cannot bypass empty or shrink safeguards',()=>{
  const p=person('Placeholder','---');
  assert.throws(()=>candidate([p],base),/EMPTY/);
  assert.throws(()=>candidate([p,person()],base,10),/SHRINK_GUARD/);
});
test('refresh logs count skipped fields without printing malformed values',async()=>{
  const f=fixture();const p=person();p.details.details.work='synthetic private value';
  f.setFetch(async()=>[p]);
  const r=await f.service.refresh();
  assert.equal(r.skippedInvalidPhoneFields,1);
  const log=f.logs.find(x=>x[1]==='refresh_complete');
  assert.equal(log[2].skippedInvalidPhoneFields,1);
  assert(!JSON.stringify(f.logs).includes('synthetic private value'));
});
