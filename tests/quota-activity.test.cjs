const {test}=require('node:test'),assert=require('node:assert/strict');
const os=require('node:os'),fs=require('node:fs/promises'),path=require('node:path');
const {QuotaReader,normalize,readLocal}=require('../runtime/quota.cjs');
const {Worker}=require('node:worker_threads');
const {once}=require('node:events');

test('new plan or changed credentials never borrow old credits within the RPC cooldown',async()=>{
  for(const change of ['plan','credential']){
    let now=1000,auth='synthetic-a',plan='plus',calls=0;
    const reader=new QuotaReader({now:()=>now,readResetCredits:true,readToken:()=>auth,
      fetch:async()=>Response.json({plan_type:plan,rate_limit:{primary_window:{used_percent:40}}}),
      rpc:async()=>normalize({rateLimitResetCredits:{availableCount:++calls===1?3:0}},'rpc',now)});
    assert.equal((await reader.refresh()).resetCredits.availableCount,3);
    now+=30000;
    if(change==='plan')plan='free';else auth='synthetic-b';
    const snapshot=await reader.refresh();
    assert.equal(snapshot.resetCredits,null);
    assert.equal(calls,1);assert.doesNotMatch(JSON.stringify(snapshot),/synthetic-/);
    now+=270000;
    assert.equal((await reader.refresh()).resetCredits.availableCount,0);
  }
});

test('a credential switch while offline isolates both windows and credits until a live reading',async()=>{
  let now=1000,auth='synthetic-a',online=true,calls=0;
  const reader=new QuotaReader({now:()=>now,readResetCredits:true,readToken:()=>auth,
    fetch:async()=>{
      if(!online)throw Error('offline');
      return Response.json({plan_type:'plus',rate_limit:{primary_window:{used_percent:auth==='synthetic-a'?72:1}}});
    },
    local:async()=>normalize({plan_type:'plus',primary:{used_percent:70}},'local',999),
    rpc:async()=>normalize({rateLimitResetCredits:{availableCount:++calls===1?3:0}},'rpc',now)});
  const a=await reader.refresh();
  assert.equal(a.windows[0].remainingPercent,28);assert.equal(a.resetCredits.availableCount,3);
  auth='synthetic-b';online=false;
  for(let i=0;i<2;i++){
    now+=30000;
    const offline=await reader.refresh();
    assert.deepEqual(offline.windows,[]);assert.equal(offline.resetCredits,null);
    assert.equal(offline.observedAt,null);assert.equal(offline.lastRpcAttemptAt,1000);
    assert.equal(offline.stale,true);assert.equal(calls,1);
  }
  online=true;now+=30000;
  const b=await reader.refresh();
  assert.equal(b.windows[0].remainingPercent,99);assert.equal(b.resetCredits,null);
  online=false;now+=30000;
  const cached=await reader.refresh();
  assert.equal(cached.windows[0].remainingPercent,99);assert.equal(cached.stale,true);
  now=301000;assert.equal((await reader.refresh()).resetCredits.availableCount,0);assert.equal(calls,2);
});

test('first authenticated refresh cannot inherit an unbound RPC reading for the same plan',async()=>{
  for(const online of [true,false]){
    let now=1000,available=false,calls=0;
    const reader=new QuotaReader({now:()=>now,readResetCredits:true,
      readToken:()=>{if(!available)throw Error('no auth');return 'synthetic-b';},
      fetch:async()=>{
        if(!online)throw Error('offline');
        return Response.json({plan_type:'plus',rate_limit:{primary_window:{used_percent:1}}});
      },
      local:async()=>null,
      rpc:async()=>{calls++;return normalize({rateLimits:{planType:'plus',primary:{usedPercent:80}},
        rateLimitResetCredits:{availableCount:3}},'rpc',now);}});
    const unbound=await reader.refresh();
    assert.equal(unbound.windows[0].remainingPercent,20);assert.equal(unbound.resetCredits.availableCount,3);
    now+=30000;available=true;
    const current=await reader.refresh();
    assert.equal(current.resetCredits,null);assert.equal(calls,1);
    assert.deepEqual(current.windows.map(w=>w.remainingPercent),online?[99]:[]);
  }
});

test('an account change during RPC cannot combine windows and credits from two accounts',async()=>{
  for(const hidden of [false,true]){
    let now=1000,auth='synthetic-a',calls=0,reads=0;
    const reader=new QuotaReader({now:()=>now,readResetCredits:true,readToken:()=>{reads++;return auth;},
      fetch:async()=>Response.json({plan_type:'plus',rate_limit:{primary_window:{used_percent:auth==='synthetic-a'?72:1}}}),
      rpc:async()=>{
        calls++;auth='synthetic-b';if(hidden)reader.pause();
        return normalize({rateLimits:{planType:'plus',primary:{usedPercent:1}},rateLimitResetCredits:{availableCount:7}},'rpc',now);
      }});
    const mixed=await reader.refresh();
    assert.equal(mixed.resetCredits,null);assert.deepEqual(mixed.windows,[]);
    assert.equal(mixed.lastRpcAttemptAt,1000);
    if(hidden){assert.equal(reads,1);assert.equal(reader.interrupted,true);reader.resume();}
    now+=30000;
    const next=await reader.refresh();
    assert.equal(next.windows[0].remainingPercent,99);assert.equal(next.resetCredits,null);assert.equal(calls,1);
  }
});

test('an RPC completed while hidden reuses its result after the same account resumes',async()=>{
  let now=1000,calls=0,reads=0;
  const reader=new QuotaReader({now:()=>now,readResetCredits:true,readToken:()=>{reads++;return 'synthetic-a';},
    fetch:async()=>Response.json({plan_type:'plus',rate_limit:{primary_window:{used_percent:72}}}),
    rpc:async()=>{calls++;reader.pause();return normalize({rateLimitResetCredits:{availableCount:0}},'rpc',now);}});
  await reader.refresh();
  assert.equal(reads,1);assert.equal(reader.interrupted,true);
  now+=30000;reader.resume();
  const current=await reader.refresh();
  assert.equal(current.windows[0].remainingPercent,28);assert.equal(current.resetCredits.availableCount,0);
  assert.equal(current.resetCredits.observedAt,1000);assert.equal(calls,1);
});

test('same-account token rotation keeps a newer offline reading without exporting identifiers',async t=>{
  const home=path.resolve('synthetic-quota-home'),file=path.join(home,'auth.json');
  let now=1000,account='synthetic-account-a',token='synthetic-token-a',online=true;
  const fsSync=require('node:fs'),original=fsSync.readFileSync;
  t.mock.method(fsSync,'readFileSync',(name,...rest)=>name===file?
    JSON.stringify({tokens:{account_id:account,access_token:token}}):original(name,...rest));
  const reader=new QuotaReader({codexHome:home,now:()=>now,readResetCredits:true,
    fetch:async()=>{
      if(!online)throw Error('offline');
      return Response.json({plan_type:'plus',rate_limit:{primary_window:{used_percent:74}}});
    },
    local:async()=>normalize({plan_type:'plus',primary:{used_percent:55}},'local',999),
    rpc:async()=>normalize({rateLimitResetCredits:{availableCount:1}},'rpc',now)});
  await reader.refresh();token='synthetic-token-b';online=false;now+=30000;
  const rotated=await reader.refresh();
  assert.equal(rotated.windows[0].remainingPercent,26);assert.equal(rotated.observedAt,1000);
  assert.equal(rotated.resetCredits.availableCount,1);assert.equal(rotated.resetCredits.stale,true);
  assert.doesNotMatch(JSON.stringify(rotated),/synthetic-|[0-9a-f]{64}/);
  account='synthetic-account-b';now+=30000;
  const switched=await reader.refresh();
  assert.deepEqual(switched.windows,[]);assert.equal(switched.resetCredits,null);
});

test('pausing during a 401 or a pending credential read prevents another authenticated request',async()=>{
  for(const phase of ['request','credential']){
    const started=Promise.withResolvers(),gate=Promise.withResolvers();
    let reads=0,requests=0,locals=0,rpcs=0;
    const reader=new QuotaReader({
      readToken:()=>{reads++;if(phase==='credential'&&reads===1){started.resolve();return gate.promise;}return 'synthetic';},
      fetch:async()=>{requests++;if(phase==='request'&&requests===1){started.resolve();return gate.promise;}
        return Response.json({rate_limit:{primary_window:{used_percent:42}}});},
      local:async()=>{locals++;return null;},rpc:async()=>{rpcs++;return null;}});
    const pending=reader.refresh();await started.promise;reader.pause();
    gate.resolve(phase==='request'?{status:401,ok:false}:'synthetic');await pending;
    assert.equal(reads,1);assert.equal(requests,phase==='request'?1:0);
    assert.equal(locals,0);assert.equal(rpcs,0);assert.equal(reader.interrupted,true);
    reader.resume();assert.equal((await reader.refresh()).windows[0].remainingPercent,58);
    assert.equal(reader.interrupted,false);
  }
});

test('a hidden reader does not fall back to disk or start RPC after its live request failed',async()=>{
  let fail,locals=0,rpcs=0;
  const reader=new QuotaReader({http:()=>new Promise((_,reject)=>{fail=reject;}),
    local:async()=>{locals++;return null;},rpc:async()=>{rpcs++;throw Error('offline');}});
  const pending=reader.refresh();reader.pause();fail(Error('offline'));await pending;
  assert.equal(locals,0);assert.equal(rpcs,0);assert.equal(reader.interrupted,true);
  reader.resume();reader.http=async()=>normalize({primary:{used_percent:88}},'http');
  assert.equal((await reader.refresh()).windows[0].remainingPercent,12);
  assert.equal(reader.interrupted,false);
});

test('an RPC result finishing while hidden remains usable without a second RPC',async()=>{
  const gate=Promise.withResolvers(),called=Promise.withResolvers();
  const reader=new QuotaReader({http:async()=>normalize({primary:{used_percent:72}},'http'),readResetCredits:true,
    rpc:()=>{called.resolve();return gate.promise;}});
  const first=reader.refresh();await called.promise;reader.pause();
  gate.resolve(normalize({rateLimitResetCredits:{availableCount:0}},'rpc'));
  await first;reader.resume();
  assert.equal(reader.snapshot.windows[0].remainingPercent,28);
  assert.equal(reader.snapshot.resetCredits.availableCount,0);
});

test('offline snapshots run off the UI thread and avoid rereading unchanged session tails',async t=>{
  const home=await fs.mkdtemp(path.join(os.tmpdir(),'oshi-local-snapshot-'));
  t.after(async()=>{assert.equal(path.dirname(home),os.tmpdir());await fs.rm(home,{recursive:true,force:true});});
  const sessions=path.join(home,'sessions');await fs.mkdir(sessions);
  const file=path.join(sessions,'sample.jsonl');
  const event=(used,day)=>JSON.stringify({type:'event_msg',timestamp:'2026-12-0'+day+'T00:00:00Z',
    payload:{type:'token_count',rate_limits:{primary:{used_percent:used,window_minutes:300}}}})+'\n';
  await fs.writeFile(file,event(70,1));
  const worker=new Worker(path.join(__dirname,'../runtime/quota-local-worker.cjs'),{workerData:{codexHome:home}});
  t.after(()=>worker.terminate());
  const read=async()=>{const p=once(worker,'message');worker.postMessage({type:'read'});return (await p)[0];};
  const first=await read();assert.equal(first.quota.windows[0].remainingPercent,30);assert.ok(first.bytesRead>0);
  const second=await read();assert.equal(second.bytesRead,0);assert.deepEqual(second.quota,first.quota);
  await fs.appendFile(file,event(90,2));
  const changed=await read();assert.equal(changed.quota.windows[0].remainingPercent,10);
  assert.deepEqual(changed.quota,await readLocal(home));assert.doesNotMatch(JSON.stringify(changed),/sample\.jsonl/);
  const reader=new QuotaReader({codexHome:home,http:async()=>{throw Error('offline');},rpc:async()=>null});
  t.after(()=>reader.close());
  assert.equal((await reader.refresh()).windows[0].remainingPercent,10);
  reader.pause();reader.resume();
  assert.equal((await reader.refresh()).windows[0].remainingPercent,10);
});
