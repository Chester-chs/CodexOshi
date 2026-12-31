// Local token indexing only. This module never imports a network or subprocess API.
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {performance}=require('node:perf_hooks');
const {createHash,randomUUID}=require('node:crypto');
const {authorizeRead,isSessionName}=require('./read-policy.cjs');
const {readZstd,ArchiveError,isArchiveError}=require('./session-data.cjs');
const TAIL_BYTES=768*1024,CACHE_MS=300000,DAY=86400000;
const CHUNK_BYTES=256*1024,MAX_LINE_BYTES=1024*1024,SAMPLE_BYTES=4096,CACHE_VERSION=3;
const MAX_ARCHIVE_INCREMENTS=250000;
const TOKEN_TYPE=Buffer.from('"token_count"'),TOTAL_FIELD=Buffer.from('"total_tokens"');
const emptyMetrics=()=>({candidateFiles:0,tailFiles:0,tailBytes:0,fullBytes:0,incrementalBytes:0,verificationBytes:0,decodedBytes:0,bytesReadThisCycle:0,chunks:0,firstResultMs:null,durationMs:0});
const counter=n=>Number.isSafeInteger(n)&&n>=0;
const identity=stat=>stat.dev+':'+stat.ino;

// Size growth with an unchanged inode is not necessarily an append. Remember
// only a digest of the first and last 4 KiB plus up to 1 KiB around the last
// token count. Unchanged files need no content I/O.
async function checkpoint(fd,state,metrics,chunk,base){
  const {offset,lastTokenAt}=state;
  if(!offset)return null;
  const hash=createHash('sha256');
  async function sample(start,end){
    if(chunk&&base<=start&&end<=base+chunk.length){
      hash.update(chunk.subarray(start-base,end-base));return;
    }
    const buffer=Buffer.allocUnsafe(end-start);
    let length=0;
    while(length<buffer.length){
      const {bytesRead}=await fd.read(buffer,length,buffer.length-length,start+length);
      if(!bytesRead)throw Error('short-session-read');
      length+=bytesRead;metrics.verificationBytes+=bytesRead;metrics.bytesReadThisCycle+=bytesRead;
    }
    hash.update(buffer);
  }
  if(offset<=2*SAMPLE_BYTES)await sample(0,offset);
  else{
    await sample(0,SAMPLE_BYTES);
    if(lastTokenAt!==null){
      const start=Math.max(SAMPLE_BYTES,lastTokenAt-512),end=Math.min(offset-SAMPLE_BYTES,lastTokenAt+512);
      if(end>start)await sample(start,end);
    }
    await sample(offset-SAMPLE_BYTES,offset);
  }
  return hash.digest('hex');
}
function knownNonToken(prefix){
  // Canonical Codex JSONL puts root metadata before payload. Classify the
  // bounded header of huge image/tool rows without parsing their content.
  const boundary=/,\s*"payload"\s*:/.exec(prefix);if(!boundary)return false;
  try{
    const header=JSON.parse(prefix.slice(0,boundary.index)+'}');
    if(typeof header.type!=='string')return false;if(header.type!=='event_msg')return true;
    const payload=prefix.slice(boundary.index+boundary[0].length),type=/^\s*\{\s*"type"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(payload);
    return Boolean(type&&JSON.parse(type[1])!=='token_count');
  }catch{return false;}
}
function oversized(state,buffer,start,end){
  state.oversizedLines++;
  if(!knownNonToken(buffer.toString('utf8',start,Math.min(end,start+4096))))state.unclassifiedLines++;
}
function tokenRecord(line){
  if(!line.includes('"token_count"'))return null;
  try{
    const event=JSON.parse(line),total=event?.payload?.info?.total_token_usage?.total_tokens;
    if(event.type!=='event_msg'||event.payload?.type!=='token_count'||!Number.isSafeInteger(total)||total<0)return null;
    const at=Date.parse(event.timestamp);return {total,at:Number.isFinite(at)?at:null};
  }catch{return null;}
}
function addRecord(state,record,now){
  const delta=Math.max(0,record.total-state.highWater),baseline=state.baseline&&!state.records;
  state.highWater=Math.max(state.highWater,record.total);state.records++;
  if(delta&&!baseline){
    if(record.at===null){state.missingTimestamps=(state.missingTimestamps||0)+1;return;}
    if(record.at>=now-30*DAY)state.increments.push({at:record.at,value:delta});
  }
}
function buckets(states,now){
  const result={hours24:0,days7:0,days30:0};
  for(const state of states)for(const event of state.increments){
    const age=now-event.at;if(age<0)continue;
    if(age<=DAY)result.hours24+=event.value;
    if(age<=7*DAY)result.days7+=event.value;
    if(age<=30*DAY)result.days30+=event.value;
  }
  return result;
}
function newState(entry,baseline=false){
  return {identity:entry.identity,size:entry.size,mtimeMs:entry.mtimeMs,ctimeMs:entry.ctimeMs,compressed:entry.compressed,
    archiveFailure:false,lastTokenAt:null,proof:null,offset:0,highWater:0,increments:[],records:0,baseline,skipLine:false,
    oversizedLines:0,unclassifiedLines:0,missingTimestamps:0,complete:false};
}
function cachedState(s){
  if(!s||typeof s.identity!=='string'||!/^\d+:\d+$/.test(s.identity)||!Number.isFinite(s.mtimeMs)||!Number.isFinite(s.ctimeMs)||
    ![s.size,s.offset,s.highWater,s.records,s.oversizedLines,s.unclassifiedLines,s.missingTimestamps].every(counter)||
    typeof s.compressed!=='boolean'||typeof s.complete!=='boolean'||s.offset>s.size||(s.complete&&s.offset!==s.size)||
    (s.archiveFailure===true&&(!s.compressed||s.complete||s.offset!==0))||
    (s.lastTokenAt!=null&&(!counter(s.lastTokenAt)||s.lastTokenAt>=s.offset||s.compressed))||
    (!s.compressed&&s.offset>0&&(typeof s.proof!=='string'||!/^[0-9a-f]{64}$/.test(s.proof)))||
    !Array.isArray(s.increments)||!s.increments.every(e=>Number.isFinite(e?.at)&&counter(e.value)&&e.value>0))return null;
  // Never restore arbitrary fields from disk into diagnostics or future caches.
  return {...newState(s),archiveFailure:s.archiveFailure===true,lastTokenAt:s.lastTokenAt??null,
    proof:s.compressed||!s.offset?null:s.proof,offset:s.offset,highWater:s.highWater,
    increments:s.increments.map(({at,value})=>({at,value})),records:s.records,skipLine:Boolean(s.skipLine),
    oversizedLines:s.oversizedLines,unclassifiedLines:s.unclassifiedLines,missingTimestamps:s.missingTimestamps,complete:s.complete};
}
function timeSeries(states,now){
  const hour=3600000,result={};
  for(const [key,count,hourly] of [['hours24',24,true],['days7',7,false],['days30',30,false]]){
    const end=new Date(now);
    if(hourly)end.setTime(now-end.getMinutes()*60000-end.getSeconds()*1000-end.getMilliseconds());
    else end.setHours(0,0,0,0);
    const first=new Date(end);if(hourly)first.setTime(end.getTime()-(count-1)*hour);else first.setDate(first.getDate()-count+1);
    const bins=[];let start=first.getTime();
    for(let n=0;n<count;n++){const next=new Date(start);if(hourly)next.setTime(start+hour);else next.setDate(next.getDate()+1);bins.push({start,end:n===count-1?now:next.getTime(),value:0});start=next.getTime();}
    result[key]={bins,total:0,asOf:now,period:hourly?'hour':'day'};
  }
  // Reuse only timestamp/delta metadata; no session I/O and no raw content.
  for(const state of states)for(const event of state.increments){
    if(event.at>now)continue;
    for(const view of Object.values(result)){
      if(event.at<view.bins[0].start)continue;
      // Local calendar days can be 23 or 25 hours across daylight saving.
      const index=view.bins.findLastIndex(b=>event.at>=b.start);
      if(index>=0){view.bins[index].value+=event.value;view.total+=event.value;}
    }
  }
  return result;
}
class TokenIndex{
  constructor(options={}){
    this.home=options.codexHome || process.env.CODEX_HOME || path.join(os.homedir(),'.codex');
    this.root=path.join(this.home,'sessions');this.cacheFile=options.cacheFile;
    this.now=options.now || Date.now;this.onUpdate=options.onUpdate || (()=>{});
    this.states=new Map();this.previews=new Map();this.loading=null;this.busy=false;this.initialized=false;
    this.paused=null;this.pendingRebuild=null;
    this.lastRefreshAt=null;this.cacheHits=0;this.refreshes=0;this.errors=0;this.discovered=0;this.lastScan=null;
    this.metrics={};this.completeCycle=false;
  }
  pause(){
    if(!this.paused)this.paused=Promise.withResolvers();
  }
  resume(){
    this.paused?.resolve();this.paused=null;
  }
  load(){
    return this.loading??=this.loadCache();
  }
  async loadCache(){
    if(!this.cacheFile)return;
    try{
      const cached=JSON.parse(await fs.readFile(this.cacheFile,'utf8'));
      // Version 2 lacks compressed sessions, checkpoint digests and read errors.
      if(cached.version!==CACHE_VERSION||!counter(cached.readErrors)||!counter(cached.filesDiscovered)||
        (cached.lastRefreshAt!==null&&!Number.isFinite(cached.lastRefreshAt))||
        !cached.files||typeof cached.files!=='object'||Array.isArray(cached.files))return;
      const states=new Map();
      for(const [key,s] of Object.entries(cached.files)){
        const file=path.join(this.root,key);
        if(!key.endsWith('.jsonl')||path.relative(this.root,file)!==key)return;
        authorizeRead({file,codexHome:this.home});
        const state=cachedState(s);if(!state)return;
        states.set(key,state);
      }
      if(cached.completeCycle&&!cached.readErrors&&cached.filesDiscovered!==states.size)return;
      this.states=states;this.lastRefreshAt=cached.lastRefreshAt;this.completeCycle=cached.completeCycle===true;
      this.errors=cached.readErrors;this.initialized=true;this.discovered=cached.filesDiscovered;
      if(cached.lastScan){
        this.lastScan=emptyMetrics();
        for(const key of Object.keys(this.lastScan))if(counter(cached.lastScan[key]))this.lastScan[key]=cached.lastScan[key];
      }
    }catch{}
  }
  async discover(){
    const entries=new Map();
    const walk=async dir=>{
      if(this.paused)await this.paused.promise;
      let children;
      try{
        if(!(await fs.lstat(dir)).isDirectory()){this.errors++;return;}
        children=await fs.readdir(dir,{withFileTypes:true});
      }catch(error){if(error.code!=='ENOENT'||dir!==this.root)this.errors++;return;}
      for(const child of children){
        if(this.paused)await this.paused.promise;
        if(child.isSymbolicLink())continue;const file=path.join(dir,child.name);
        if(child.isDirectory()){await walk(file);continue;}
        if(!child.isFile()||!isSessionName(child.name))continue;
        // The uncompressed source wins while compression is in progress.
        // Both forms share a key so a migration can never add a second total.
        const compressed=child.name.endsWith('.zst'),key=path.relative(this.root,compressed?file.slice(0,-4):file);
        if(compressed&&entries.has(key))continue;
        try{
          authorizeRead({file,codexHome:this.home});
          const stat=await fs.lstat(file,{bigint:true});
          if(!stat.isFile()||!counter(Number(stat.size)))throw Error('invalid-session-file');
          entries.set(key,{file,key,compressed,size:Number(stat.size),mtimeMs:Number(stat.mtimeNs)/1e6,ctimeMs:Number(stat.ctimeNs)/1e6,identity:identity(stat)});
        }catch{this.errors++;}
      }
    };
    await walk(this.root);return [...entries.values()].sort((a,b)=>b.mtimeMs-a.mtimeMs);
  }
  snapshot(cacheHit=false){
    const states=new Map([...this.states,...this.previews]);
    // Completed history replaces its preview atomically, never adds it twice.
    for(const [key,state] of this.states)if(state.complete)states.set(key,state);
    const values=[...states.values()],indexed=[...this.states.values()].filter(s=>s.complete).length;
    const partial=!this.completeCycle||this.errors>0||values.length!==this.discovered||values.some(s=>!s.complete||s.unclassifiedLines||s.missingTimestamps);
    const asOf=this.busy?this.now():(this.lastRefreshAt??this.now());
    return {values:buckets(values,asOf),series:timeSeries(values,asOf),highWaterTotal:values.reduce((sum,s)=>sum+s.highWater,0),
      coverage:this.busy?'indexing':partial?'partial':'complete',filesIndexed:indexed,filesDiscovered:this.discovered,
      observedAt:this.lastRefreshAt,cacheHit,cacheHits:this.cacheHits,refreshes:this.refreshes,
      metrics:{...this.metrics},lastScan:this.lastScan,readErrors:this.errors,
      oversizedLines:values.reduce((sum,s)=>sum+(s.oversizedLines||0),0),missingTimestamps:values.reduce((sum,s)=>sum+(s.missingTimestamps||0),0)};
  }
  publish(){
    if(this.metrics.firstResultMs===null)this.metrics.firstResultMs=Math.round(performance.now()-this.started);
    this.onUpdate(this.snapshot());this.lastPublish=performance.now();
  }
  async save(){
    if(!this.cacheFile)return;
    const temp=this.cacheFile+'.'+randomUUID()+'.tmp';
    let created=false;
    try{
      await fs.mkdir(path.dirname(this.cacheFile),{recursive:true});
      const file=await fs.open(temp,'wx',0o600);created=true;
      try{
        await file.writeFile(JSON.stringify({version:CACHE_VERSION,lastRefreshAt:this.lastRefreshAt,completeCycle:this.completeCycle,
          readErrors:this.errors,filesDiscovered:this.discovered,lastScan:this.lastScan,files:Object.fromEntries(this.states)}));
      }finally{await file.close();}
      await fs.rename(temp,this.cacheFile);
    }catch{
      // Never follow pre-existing temp links or leave partial cache contents.
      if(created)await fs.unlink(temp).catch(()=>{});
    }
  }
  async scan(entry,state,mode){
    let fd;
    try{
      if(this.paused)await this.paused.promise;
      fd=await fs.open(entry.file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));
      const stat=await fd.stat({bigint:true});
      if(!stat.isFile()||identity(stat)!==entry.identity||stat.size<entry.size)throw Error('session-changed');
      if(mode==='incremental'&&state.proof!==await checkpoint(fd,state,this.metrics)){
        Object.assign(state,newState(entry));mode='full';
      }
      let offset=mode==='tail'?Math.max(0,entry.size-TAIL_BYTES):state.offset;
      const truncated=mode==='tail'&&offset>0;
      // A mid-scan save during an append may already be past the old EOF.
      state.size=entry.size;state.mtimeMs=entry.mtimeMs;state.ctimeMs=entry.ctimeMs;
      state.baseline=truncated;state.complete=false;
      let skip=state.skipLine||truncated,carry=Buffer.alloc(0),joined,base,savedPrevious=false;
      const countRead=length=>{this.metrics.bytesReadThisCycle+=length;this.metrics[mode+'Bytes']+=length;};
      const parseRecord=(line,position)=>{
        if(!line.includes(TOKEN_TYPE))return;
        const record=tokenRecord(line.toString('utf8'));if(!record)return;
        if(!entry.compressed)state.lastTokenAt=position+Math.max(0,line.indexOf(TOTAL_FIELD));
        addRecord(state,record,this.now());
        // Output bytes alone do not bound retained metadata on dense inputs.
        if(entry.compressed&&state.increments.length>MAX_ARCHIVE_INCREMENTS)throw new ArchiveError('session-event-limit');
      };
      const consume=async chunk=>{
        if(this.paused)await this.paused.promise;
        this.metrics.chunks++;
        if(entry.compressed)this.metrics.decodedBytes+=chunk.length;
        base=offset-carry.length;joined=carry.length?Buffer.concat([carry,chunk]):chunk;
        let start=0,end;
        while((end=joined.indexOf(10,start))>=0){
          if(!skip){
            if(end-start>MAX_LINE_BYTES)oversized(state,joined,start,end);
            else parseRecord(joined.subarray(start,end),base+start);
          }
          skip=false;start=end+1;state.offset=base+start;
        }
        offset+=chunk.length;
        if(skip){carry=Buffer.alloc(0);state.offset=offset;}
        else if(joined.length-start>MAX_LINE_BYTES){skip=true;carry=Buffer.alloc(0);oversized(state,joined,start,joined.length);state.offset=offset;}
        else carry=Buffer.from(joined.subarray(start));
        state.skipLine=skip;
        if(mode!=='tail'&&performance.now()-this.lastPublish>250){
          if(!entry.compressed)state.proof=await checkpoint(fd,state,this.metrics,joined,base);
          this.publish();
          // A single compressed stream has no trustworthy mid-frame offset.
          // Persist prior files once while it runs, not on every progress tick.
          if(!entry.compressed||!savedPrevious){await this.save();savedPrevious=true;}
        }
        // Parsing and I/O live in a Worker, yielding between bounded chunks.
        await new Promise(resolve=>setImmediate(resolve));
      };
      if(entry.compressed){
        await readZstd(fd,entry.size,consume,{onRead:countRead});
      }else{
        const buffer=Buffer.allocUnsafe(CHUNK_BYTES);
        while(offset<entry.size){
          if(this.paused)await this.paused.promise;
          const count=Math.min(CHUNK_BYTES,entry.size-offset),{bytesRead}=await fd.read(buffer,0,count,offset);
          if(!bytesRead)throw Error('short-session-read');
          countRead(bytesRead);await consume(buffer.subarray(0,bytesRead));
        }
      }
      if(carry.length&&!skip){
        // A final complete JSON record need not end in a newline. Incomplete
        // records keep the preceding checkpoint for the next append/restart.
        let valid=true;
        try{JSON.parse(carry.toString('utf8'));}catch{valid=false;}
        if(valid){parseRecord(carry,offset-carry.length);state.offset=offset;}
      }
      state.complete=state.offset===offset;
      if(entry.compressed){
        state.offset=state.complete?entry.size:0;
        if(!state.complete){state.archiveFailure=true;this.errors++;}
      }else if(!truncated)state.proof=await checkpoint(fd,state,this.metrics,joined,base);
    }catch(error){
      // An invalid compressed stream can yield data before its final checksum
      // or block boundary fails. Never publish or persist those tentative sums.
      this.errors++;Object.assign(state,newState(entry));
      state.archiveFailure=entry.compressed&&isArchiveError(error);
    }finally{if(fd)await fd.close();}
  }
  async refresh({rebuild=false}={}){
    await this.load();
    if(this.busy){
      // Coalesce explicit rebuilds behind the current pass instead of losing
      // the request or interrupting an in-flight decoder.
      if(rebuild===true){this.pendingRebuild??=Promise.withResolvers();return this.pendingRebuild.promise;}
      this.cacheHits++;return this.snapshot(true);
    }
    const age=this.now()-this.lastRefreshAt;
    if(rebuild===true)this.states.clear();
    else if(this.initialized&&this.completeCycle&&Number.isFinite(this.lastRefreshAt)&&age>=0&&age<CACHE_MS){
      this.metrics=emptyMetrics();this.cacheHits++;return this.snapshot(true);
    }
    this.busy=true;this.completeCycle=false;this.errors=0;this.refreshes++;this.metrics=emptyMetrics();this.started=performance.now();this.lastPublish=this.started;
    try{
      this.previews.clear();
      const entries=await this.discover();this.discovered=entries.length;const keys=new Set(entries.map(e=>e.key));
      if(!this.errors)for(const key of this.states.keys())if(!keys.has(key))this.states.delete(key);
      for(const entry of entries){const s=this.states.get(entry.key);
        if(s&&(s.identity!==entry.identity||s.compressed!==entry.compressed||entry.size<s.size||
          (entry.compressed&&entry.size!==s.size)||(entry.size===s.size&&(entry.mtimeMs!==s.mtimeMs||entry.ctimeMs!==s.ctimeMs))))this.states.delete(entry.key);
        else if(s)s.increments=s.increments.filter(e=>e.at>=this.now()-30*DAY);
      }
      // Compressed streams have no seekable tail. Decode them once, after the
      // bounded preview, and publish their totals only after full validation.
      const candidates=entries.filter(e=>!e.compressed&&!this.states.has(e.key)).slice(0,300);this.metrics.candidateFiles=candidates.length;
      const scanned=new Set();
      for(const entry of candidates){
        const state=newState(entry);await this.scan(entry,state,'tail');this.metrics.tailFiles++;
        if(entry.size<=TAIL_BYTES){this.states.set(entry.key,state);scanned.add(entry.key);}else{state.complete=false;this.previews.set(entry.key,state);}
        if(this.metrics.tailFiles%16===0)this.publish();
      }
      this.publish();
      for(const entry of entries){
        if(this.paused)await this.paused.promise;
        let state=this.states.get(entry.key);
        if(scanned.has(entry.key)||(state?.complete&&state.offset===entry.size))continue;
        if(state?.archiveFailure){this.errors++;continue;}
        if(entry.compressed){
          state=newState(entry);await this.scan(entry,state,'full');this.states.set(entry.key,state);
        }else{
          if(!state){state=newState(entry);this.states.set(entry.key,state);}
          await this.scan(entry,state,state.offset===0?'full':'incremental');
        }
        this.previews.delete(entry.key);if(performance.now()-this.lastPublish>250){this.publish();await this.save();}
      }
      if(this.paused)await this.paused.promise;
      this.initialized=true;this.lastRefreshAt=this.now();this.metrics.durationMs=Math.round(performance.now()-this.started);
      this.completeCycle=true;this.lastScan={...this.metrics};await this.save();this.busy=false;
      const result=this.snapshot();this.onUpdate(result);return result;
    }finally{
      this.busy=false;
      if(this.pendingRebuild){
        const pending=this.pendingRebuild;this.pendingRebuild=null;
        this.refresh({rebuild:true}).then(pending.resolve,pending.reject);
      }
    }
  }
}
module.exports={tokenRecord,addRecord,buckets,timeSeries,TokenIndex,TAIL_BYTES,CACHE_MS};
