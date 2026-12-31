const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const zlib=require('node:zlib'),{Worker}=require('node:worker_threads');
const {once}=require('node:events'),{setTimeout:delay}=require('node:timers/promises');
const {TokenIndex,CACHE_MS}=require('../runtime/tokens.cjs');
const {authorizeRead}=require('../runtime/read-policy.cjs');
const {readZstd}=require('../runtime/session-data.cjs');
const now=Date.parse('2026-10-10T12:00:00Z'),day=86400000;
const line=(n,at=now)=>JSON.stringify({type:'event_msg',timestamp:new Date(at).toISOString(),payload:{type:'token_count',info:{total_token_usage:{total_tokens:n}}}})+'\n';
const compress=value=>zlib.zstdCompressSync(value);
async function fixture(t){
  const home=await fs.mkdtemp(path.join(os.tmpdir(),'widget-token-data-'));
  t.after(async()=>{
    assert.equal(path.dirname(path.resolve(home)),path.resolve(os.tmpdir()));
    await fs.rm(home,{recursive:true,force:true});
  });
  const sessions=path.join(home,'sessions'),cacheFile=path.join(home,'index.json');
  await fs.mkdir(sessions);
  let time=now;
  return {home,sessions,cacheFile,file:name=>path.join(sessions,name),advance:()=>{time+=CACHE_MS;},
    index:options=>new TokenIndex({codexHome:home,cacheFile,now:()=>time,...options})};
}

test('multi-frame zstd joins split records, bounds huge lines and reuses a validated cache',async t=>{
  const f=await fixture(t),file=f.file('history.jsonl.zst');
  const data=line(100,now-2*day)+JSON.stringify({type:'response_item',payload:{content:'private-fixture'.repeat(90000)}})+'\n'+line(500)+line(540).trimEnd();
  const skip=Buffer.from([0x50,0x2a,0x4d,0x18,2,0,0,0,1,2]);
  const bytes=Buffer.concat([compress(data.slice(0,55)),skip,compress(data.slice(55))]);
  await fs.writeFile(file,bytes);
  const updates=[];
  let q=await f.index({onUpdate:state=>updates.push(state)}).refresh();
  assert.deepEqual(q.values,{hours24:440,days7:540,days30:540});
  assert.equal(q.coverage,'complete');assert.equal(q.oversizedLines,1);assert.equal(q.filesIndexed,1);
  assert.equal(q.metrics.fullBytes,bytes.length);assert.equal(q.metrics.decodedBytes,Buffer.byteLength(data));
  assert.equal(q.metrics.tailBytes,0);assert.ok(q.metrics.chunks>1);
  assert.equal(updates[0].coverage,'indexing');assert.equal(updates[0].metrics.decodedBytes,0);
  assert.doesNotMatch(await fs.readFile(f.cacheFile,'utf8'),/private-fixture|token_count|total_tokens/);
  q=await f.index().refresh();assert.equal(q.cacheHit,true);assert.equal(q.metrics.bytesReadThisCycle,0);
  f.advance();q=await f.index().refresh();
  assert.equal(q.cacheHit,false);assert.equal(q.metrics.bytesReadThisCycle,0);assert.equal(q.metrics.decodedBytes,0);
  assert.equal(q.values.hours24,440);
});

test('same-name compression and restoration have one logical total, even with a broken temporary copy',async t=>{
  const f=await fixture(t),plain=f.file('a.jsonl'),archive=plain+'.zst';
  await fs.writeFile(plain,line(50));await fs.writeFile(archive,'unfinished');
  await fs.mkdir(f.file('nested'));await fs.writeFile(f.file('nested/a.jsonl.zst'),compress(line(25)));
  const check=async n=>{
    const q=await f.index().refresh();
    assert.equal(q.coverage,'complete');assert.equal(q.filesDiscovered,2);assert.equal(q.filesIndexed,2);
    assert.equal(q.highWaterTotal,n);assert.equal(q.values.hours24,n);f.advance();
  };
  await check(75);
  await fs.writeFile(archive,compress(line(50)));await fs.appendFile(plain,line(60));await check(85);
  await fs.writeFile(archive,compress(line(50)+line(60)));await fs.unlink(plain);await check(85);
  await fs.appendFile(archive,compress(line(65)));await check(90);
  await fs.writeFile(plain,line(65)+line(70));await check(95);
});

test('invalid, truncated and checksum-failed compressed sessions remain partial and never publish unverified totals',async t=>{
  const f=await fixture(t),updates=[];
  const checksum=zlib.zstdCompressSync(line(888),{params:{[zlib.constants.ZSTD_c_checksumFlag]:1}});
  checksum[checksum.length-1]^=1;
  const broken=[Buffer.alloc(0),Buffer.from('garbage'),compress(line(777)).subarray(0,-1),checksum,
    Buffer.concat([compress(line(900)+'x'.repeat(300000)+'\n'),compress(line(901)).subarray(0,-1)])];
  await fs.writeFile(f.file('good.jsonl'),line(17));
  for(const [i,b] of broken.entries())await fs.writeFile(f.file(i+'.jsonl.zst'),b);
  let q=await f.index({onUpdate:s=>updates.push(s)}).refresh();
  assert.equal(q.coverage,'partial');assert.equal(q.readErrors,broken.length);
  assert.equal(q.filesDiscovered,broken.length+1);assert.equal(q.filesIndexed,1);assert.equal(q.values.hours24,17);
  assert.ok(updates.every(s=>s.highWaterTotal<=17));
  q=await f.index().refresh();assert.equal(q.cacheHit,true);assert.equal(q.coverage,'partial');assert.equal(q.readErrors,broken.length);
  f.advance();q=await f.index().refresh();
  assert.equal(q.cacheHit,false);assert.equal(q.coverage,'partial');assert.equal(q.readErrors,broken.length);
  assert.equal(q.metrics.bytesReadThisCycle,0);assert.equal(q.metrics.decodedBytes,0);
  q=await f.index().refresh({rebuild:true});
  assert.equal(q.coverage,'partial');assert.equal(q.readErrors,broken.length);assert.ok(q.metrics.fullBytes>0);
  for(const i of broken.keys())await fs.writeFile(f.file(i+'.jsonl.zst'),compress(line(10)));
  f.advance();q=await f.index().refresh();
  assert.equal(q.coverage,'complete');assert.equal(q.values.hours24,17+10*broken.length);
});

test('high expansion is bounded once, remembered after restart and retried on replacement',async t=>{
  const f=await fixture(t),archive=f.file('dense.jsonl.zst');
  const frame=compress(Buffer.alloc(1024*1024,65));
  await fs.writeFile(archive,Buffer.concat([compress(line(700)),...Array(129).fill(frame)]));
  let q=await f.index().refresh();
  assert.equal(q.coverage,'partial');assert.equal(q.readErrors,1);assert.equal(q.highWaterTotal,0);
  assert.ok(q.metrics.decodedBytes>0&&q.metrics.decodedBytes<=128*1024**2);
  f.advance();q=await f.index().refresh();
  assert.equal(q.coverage,'partial');assert.equal(q.readErrors,1);assert.equal(q.metrics.bytesReadThisCycle,0);
  assert.equal(q.metrics.decodedBytes,0);
  await fs.writeFile(archive,compress(line(85)));f.advance();q=await f.index().refresh();
  assert.equal(q.coverage,'complete');assert.equal(q.values.hours24,85);
});

test('temporary compressed-file I/O errors are retried without a metadata change',async t=>{
  const f=await fixture(t),archive=f.file('locked.jsonl.zst');
  await fs.writeFile(archive,compress(line(30)));
  const open=fs.open;
  const failing=t.mock.method(fs,'open',async(file,...args)=>{
    if(file===archive)throw Object.assign(Error('unavailable'),{code:'EACCES'});
    return open(file,...args);
  });
  let q=await f.index().refresh();assert.equal(q.coverage,'partial');assert.equal(q.readErrors,1);
  failing.mock.restore();
  f.advance();q=await f.index().refresh();
  assert.equal(q.coverage,'complete');assert.equal(q.readErrors,0);assert.equal(q.highWaterTotal,30);
  assert.ok(q.metrics.decodedBytes>0);
});

test('unavailable zstd support keeps plain files readable, and the streaming decoder enforces an output limit',async t=>{
  const f=await fixture(t),archive=f.file('b.jsonl.zst'),bytes=compress(line(700));
  await fs.writeFile(f.file('a.jsonl'),line(10));await fs.writeFile(archive,bytes);
  const fd=await fs.open(archive,'r');
  try{
    await assert.rejects(readZstd(fd,bytes.length,()=>assert.fail('oversized output must not be delivered'),{maxOutputBytes:32}),/session-output-limit/);
  }finally{await fd.close();}
  const descriptor=Object.getOwnPropertyDescriptor(zlib,'createZstdDecompress');
  try{
    Object.defineProperty(zlib,'createZstdDecompress',{value:undefined,configurable:true});
    const q=await f.index().refresh();
    assert.equal(q.coverage,'partial');assert.equal(q.readErrors,1);assert.equal(q.values.hours24,10);
  }finally{Object.defineProperty(zlib,'createZstdDecompress',descriptor);}
  f.advance();const restored=await f.index().refresh();
  assert.equal(restored.coverage,'complete');assert.equal(restored.values.hours24,710);
});

test('directory read failure stays partial throughout the five-minute cache including process restart',async t=>{
  const f=await fixture(t),nested=f.file('locked');
  await fs.mkdir(nested);await fs.writeFile(f.file('locked/b.jsonl'),line(40));await fs.writeFile(f.file('a.jsonl'),line(10));
  const read=fs.readdir;
  const failing=t.mock.method(fs,'readdir',async(dir,...args)=>{
    if(dir===nested)throw Object.assign(Error('denied'),{code:'EACCES'});
    return read(dir,...args);
  });
  const index=f.index();
  let q=await index.refresh();assert.equal(q.coverage,'partial');assert.equal(q.readErrors,1);assert.equal(q.filesDiscovered,1);
  failing.mock.restore();
  for(const reader of [index,f.index()]){
    q=await reader.refresh();assert.equal(q.cacheHit,true);assert.equal(q.coverage,'partial');
    assert.equal(q.readErrors,1);assert.equal(q.values.hours24,10);assert.equal(q.metrics.bytesReadThisCycle,0);
  }
  f.advance();q=await f.index().refresh();
  assert.equal(q.coverage,'complete');assert.equal(q.readErrors,0);assert.equal(q.values.hours24,50);
});

test('same-inode growth checks the old prefix before incremental parsing, even on reload',async t=>{
  const f=await fixture(t),file=f.file('a.jsonl');
  const pad=JSON.stringify({type:'response_item',payload:{text:'x'.repeat(300000)}})+'\n';
  await fs.writeFile(file,line(900)+pad);
  const before=await fs.stat(file,{bigint:true});
  assert.equal((await f.index().refresh()).values.hours24,900);
  await fs.writeFile(file,line(100)+pad+line(200));
  assert.equal((await fs.stat(file,{bigint:true})).ino,before.ino);
  f.advance();let q=await f.index().refresh();
  assert.equal(q.highWaterTotal,200);assert.equal(q.values.hours24,200);assert.ok(q.metrics.fullBytes>0);
  await fs.writeFile(file,line(100)+pad+line(120)+line(130));
  f.advance();q=await f.index().refresh();assert.equal(q.highWaterTotal,130);
  await fs.appendFile(file,line(160));f.advance();q=await f.index().refresh();
  assert.equal(q.highWaterTotal,160);assert.equal(q.metrics.fullBytes,0);assert.equal(q.metrics.tailBytes,0);
  assert.equal(q.metrics.incrementalBytes,Buffer.byteLength(line(160)));
  assert.ok(q.metrics.verificationBytes>0&&q.metrics.verificationBytes<=16*1024);
});

test('a rewritten token surrounded by unchanged 5 KiB rows invalidates append checkpoints',async t=>{
  const f=await fixture(t),file=f.file('a.jsonl');
  const pad=JSON.stringify({type:'response_item',payload:{text:'x'.repeat(5120)}})+'\n';
  await fs.writeFile(file,pad+line(900)+pad);
  const before=await fs.stat(file,{bigint:true});
  assert.equal((await f.index().refresh()).values.hours24,900);
  await fs.writeFile(file,pad+line(100)+pad+line(200));
  assert.equal((await fs.stat(file,{bigint:true})).ino,before.ino);
  f.advance();let q=await f.index().refresh();
  assert.equal(q.coverage,'complete');assert.equal(q.values.hours24,200);assert.equal(q.highWaterTotal,200);
  assert.ok(q.metrics.fullBytes>0);
  await fs.appendFile(file,pad);f.advance();q=await f.index().refresh();
  assert.equal(q.metrics.fullBytes,0);assert.equal(q.metrics.incrementalBytes,Buffer.byteLength(pad));
  await fs.appendFile(file,line(250));f.advance();q=await f.index().refresh();
  assert.equal(q.highWaterTotal,250);assert.equal(q.metrics.fullBytes,0);
  assert.ok(q.metrics.verificationBytes<=18*1024);
});

test('a checkpoint taken partway through an append resumes past the old EOF',async t=>{
  const f=await fixture(t),file=f.file('a.jsonl');
  await fs.writeFile(file,line(100));await f.index().refresh();
  const rest=JSON.stringify({type:'response_item',payload:{text:'x'.repeat(400000)}})+'\n'+line(180);
  await fs.appendFile(file,line(120)+rest);f.advance();
  const index=f.index(),scan=index.scan.bind(index),save=index.save.bind(index);
  let checkpoint;
  t.mock.method(index,'scan',(...args)=>{index.lastPublish=-Infinity;return scan(...args);});
  t.mock.method(index,'save',async()=>{
    await save();
    if(!index.completeCycle&&!checkpoint)checkpoint=await fs.readFile(f.cacheFile,'utf8');
  });
  assert.equal((await index.refresh()).values.hours24,180);
  assert.equal(JSON.parse(checkpoint).files['a.jsonl'].offset,Buffer.byteLength(line(100)+line(120)));
  await fs.writeFile(f.cacheFile,checkpoint);
  const q=await f.index().refresh();
  assert.equal(q.values.hours24,180);assert.equal(q.metrics.incrementalBytes,Buffer.byteLength(rest));
  assert.equal(q.metrics.fullBytes,0);assert.equal(q.metrics.tailBytes,0);
});

test('a legacy or malformed cache cannot claim a complete new index or restore untrusted keys',async t=>{
  const f=await fixture(t);
  await fs.writeFile(f.file('b.jsonl.zst'),compress(line(40)));
  await fs.writeFile(f.cacheFile,JSON.stringify({version:2,lastRefreshAt:now,completeCycle:true,files:{}}));
  let q=await f.index().refresh();assert.equal(q.cacheHit,false);assert.equal(q.values.hours24,40);
  const cache=JSON.parse(await fs.readFile(f.cacheFile,'utf8'));
  cache.files['../outside.jsonl']=cache.files['b.jsonl'];delete cache.files['b.jsonl'];
  await fs.writeFile(f.cacheFile,JSON.stringify(cache));
  q=await f.index().refresh();assert.equal(q.cacheHit,false);assert.equal(q.values.hours24,40);
  const op=name=>()=>authorizeRead({file:f.file(name),codexHome:f.home});
  assert.doesNotThrow(op('nested/b.jsonl.zst'));
  for(const name of ['../outside.jsonl.zst','a.jsonl.zst.tmp','a.zst','a:private.jsonl.zst'])assert.throws(op(name),/allowlist/);
});

test('the sessions root cannot be a directory link to another location',async t=>{
  const f=await fixture(t),external=path.join(f.home,'external');
  await fs.mkdir(external);await fs.writeFile(path.join(external,'hidden.jsonl.zst'),compress(line(777)));
  await fs.rmdir(f.sessions);
  await fs.symlink(external,f.sessions,process.platform==='win32'?'junction':'dir');
  const q=await f.index().refresh();
  assert.equal(q.coverage,'partial');assert.equal(q.filesDiscovered,0);assert.equal(q.highWaterTotal,0);
});

test('pausing during zstd decoding preserves stream progress without restarting or exposing partial totals',{timeout:5000},async t=>{
  const f=await fixture(t),paused=Promise.withResolvers();
  const padding=JSON.stringify({type:'response_item',payload:{text:'x'.repeat(1500000)}})+'\n';
  const data=line(80)+padding+line(140),bytes=compress(data);
  await fs.writeFile(f.file('large.jsonl.zst'),bytes);
  let requested=false;
  const index=f.index({now:()=>{
    if(!requested&&index.metrics.decodedBytes>0){requested=true;index.pause();paused.resolve();}
    return now;
  }});
  const result=index.refresh();
  await paused.promise;
  const before=index.snapshot();await delay(30);
  assert.ok(before.metrics.decodedBytes>0&&before.metrics.decodedBytes<Buffer.byteLength(data));
  assert.equal(before.highWaterTotal,0);assert.equal(index.metrics.decodedBytes,before.metrics.decodedBytes);
  index.resume();
  const q=await result;
  assert.equal(q.coverage,'complete');assert.equal(q.values.hours24,140);assert.equal(q.refreshes,1);
  assert.equal(q.metrics.fullBytes,bytes.length);assert.equal(q.metrics.decodedBytes,Buffer.byteLength(data));
});

test('explicit rebuilds during a paused pass coalesce and bypass the failure cache exactly once',{timeout:5000},async t=>{
  const f=await fixture(t),ready=Promise.withResolvers();
  await fs.writeFile(f.file('bad.jsonl.zst'),'bad archive');
  const index=f.index({onUpdate:q=>{
    if(q.coverage==='indexing'&&q.refreshes===1){index.pause();ready.resolve();}
  }});
  const first=index.refresh();await ready.promise;
  const second=index.refresh({rebuild:true}),third=index.refresh({rebuild:true});
  await Promise.resolve();index.resume();
  const [a,b,c]=await Promise.all([first,second,third]);
  assert.equal(a.refreshes,1);assert.equal(b.refreshes,2);assert.equal(c.refreshes,2);
  assert.equal(b.coverage,'partial');assert.ok(b.metrics.fullBytes>0);assert.equal(index.refreshes,2);
});

test('worker pause holds a pending read, resume continues it, and a fresh read also resumes', {timeout:10000},async t=>{
  const f=await fixture(t);
  await fs.writeFile(f.file('history.jsonl.zst'),compress(line(123,Date.now())));
  const worker=new Worker(path.resolve(__dirname,'../runtime/token-worker.cjs'),{workerData:{codexHome:f.home}});
  try{
    const updates=[];
    const finished=new Promise((resolve,reject)=>{
      worker.on('error',reject);worker.on('message',m=>{if(m.type==='tokens'){updates.push(m.value);if(m.value.coverage!=='indexing')resolve(m.value);}});
    });
    worker.postMessage({type:'read'});worker.postMessage({type:'pause'});
    await once(worker,'online');await delay(100);
    assert.ok(updates.every(q=>q.coverage==='indexing'));
    worker.postMessage({type:'resume'});
    const q=await finished;assert.equal(q.values.hours24,123);assert.equal(q.refreshes,1);
    worker.postMessage({type:'pause'});
    const cached=once(worker,'message');worker.postMessage({type:'read'});
    const [message]=await cached;assert.equal(message.value.cacheHit,true);assert.equal(message.value.metrics.bytesReadThisCycle,0);
  }finally{await worker.terminate();}
});
