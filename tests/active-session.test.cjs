const {test}=require('node:test');
const assert=require('node:assert/strict');
const {mainHarness}=require('./main-harness.cjs');

async function fixture(){
  const h=await mainHarness();
  h.run(`let visible=false;win.isVisible=()=>visible;win.showInactive=()=>visible=true;win.hide=()=>visible=false;
    win.webContents.sendInputEvent=()=>{};
    screen.getDisplayMatching=()=>({workAreaSize:{width:1920,height:1040}});`);
  const socket=h.socket();
  const send=patch=>socket.emit('data',JSON.stringify({token:h.bridgeInfo.token,state:{
    active:true,visible:true,attached:true,hostAlive:true,dpi:96,bounds:{width:1240,height:550},...patch
  }})+'\n');
  const tick=(patch,count)=>{for(let i=0;i<count;i++){send(patch);h.advance(1000);}};
  return {h,send,tick,rect:()=>JSON.parse(h.run('JSON.stringify(region[0])'))};
}

test('inactive, modal, detached and minimized hosts suspend scheduled reads and resume once',async()=>{
  for(const inactive of [{active:false},{visible:false},{attached:false},{modal:true}]){
    const {h,tick}=await fixture();tick({},1);
    assert.equal(h.reads.quota,1);
    tick(inactive,1);
    const before={...h.reads};
    tick(inactive,62);h.ipc('read-tokens');
    assert.deepEqual(h.reads,before,JSON.stringify(inactive));
    tick({},1);
    assert.equal(h.reads.quota,2);
    tick({},1);assert.equal(h.reads.quota,2);
  }
});

test('unpinning freezes a temporary fit until the viewport changes, not the input height',async()=>{
  const {h,send,rect}=await fixture();
  const composer={x:392,y:205,width:737,height:328,viewportWidth:1240,viewportHeight:550};
  send({composer});await h.ipc('panel-dock',true);
  h.ipc('character-size',{contentWidth:600,contentHeight:800,targetHeight:420});
  const pinned=rect();assert.equal(pinned.height,185);
  await h.ipc('panel-dock',false);assert.deepEqual(rect(),pinned);
  h.gesture({type:'drag',x:50,y:50});h.gesture({type:'end'});
  const moved=rect();
  send({composer:{...composer,y:434,height:99}});
  assert.deepEqual(rect(),moved);
  send({composer});assert.deepEqual(rect(),moved);
  send({bounds:{width:1920,height:1040}});
  assert.deepEqual(rect(),{x:50,y:50,width:315,height:420});
});

test('empty horizontal gutters never lift the pinned portrait above the composer',async()=>{
  const {h,send,rect}=await fixture();
  const bounds={width:1920,height:1040};
  const composer={x:520,y:904,width:820,height:110,viewportWidth:1920,viewportHeight:1040};
  send({bounds});await h.ipc('panel-dock',true);
  h.ipc('character-size',{contentWidth:700,contentHeight:500,targetHeight:420});
  const base=rect();
  send({bounds,composer});assert.deepEqual(rect(),base);
  send({bounds,composer:{...composer,width:920}});
  assert.equal(rect().y+rect().height,composer.y-12);
});

test('transparent pixels pass pointer and wheel input through without changing footer controls',async()=>{
  const {h,send,rect}=await fixture();send({bounds:{width:1920,height:1040}});
  await h.ipc('panel-dock',true);
  const size={contentWidth:199,contentHeight:280,targetWidth:199,targetHeight:280};
  h.ipc('character-size',size);
  const data=new Uint8ClampedArray(4*4*4);
  for(const i of [3,7,11,15])data[4*i+3]=255;
  const mask=require('../desktop/ui/image-processing.js').hitMask({width:4,data},{x:0,y:0,width:4,height:4});
  const surface={width:199,height:280,mirrored:false,mask,source:{x:0,y:0,width:4,height:4},
    art:{x:0,y:0,width:199,height:228},footer:{x:0,width:199}};
  h.ipc('character-surface',surface);
  const {x,y}=rect();
  function hit(dx,dy){return h.run(`hitRegion(region,${x+dx},${y+dy})`);}
  assert.equal(hit(50,80),false);assert.equal(hit(185,80),true);
  assert.equal(hit(50,250),true);assert.equal(hit(180,250),true);
  assert.equal(h.run(`wheelInput({x:${x+50},y:${y+80},delta:120},host,region)`),null);
  h.ipc('character-size',{...size,contentWidth:190,contentHeight:100});
  assert.equal(hit(50,80),false,'same-sized layout cannot discard a measured mask');
  h.ipc('character-surface',{...surface,mask:{...mask,bits:new Uint8Array(0)}});
  assert.equal(hit(185,80),true,'malformed mask ignored');
  h.ipc('open-settings');
  send({bounds:{width:1920,height:1040},gapClick:{x:x+185,y:y+80}});
  assert.equal(h.run('expanded'),true);
  send({bounds:{width:1920,height:1040},gapClick:{x:x+50,y:y+80}});
  assert.equal(h.run('expanded'),false);
  assert.equal(h.run('Object.hasOwn(host,"gapClick")'),false);
  await h.ipc('panel-dock',false);
  h.gesture({type:'drag',x:50,y:50});h.gesture({type:'end'});
  h.ipc('character-surface',{...surface,mirrored:true});
  assert.equal(h.run('hitRegion(region,65,100)'),true);
  assert.equal(h.run('hitRegion(region,215,100)'),false);
});

test('animated limb motion does not move the entire widget up and down',async()=>{
  const {h,send,rect}=await fixture();
  const bounds={width:1920,height:1040};
  send({bounds,composer:{x:1200,y:860,width:570,height:85,viewportWidth:1920,viewportHeight:1040}});
  await h.ipc('panel-dock',true);
  h.ipc('character-size',{contentWidth:199,contentHeight:280,targetWidth:199,targetHeight:280});
  const surface={width:199,height:280,mirrored:false,animated:true,source:{x:0,y:0,width:2,height:1},
    art:{x:0,y:0,width:199,height:228},footer:{x:0,width:199}};
  const first=rect();
  for(let n=0;n<10;n++){
    h.ipc('character-surface',{...surface,mask:{width:2,height:1,step:1,bits:Uint8Array.of(n%2?1:2)}});
    assert.deepEqual(rect(),first);
  }
});

test('quick foreground switches neither repeat nor indefinitely postpone live reads',async()=>{
  const {h,tick}=await fixture();tick({},1);
  for(let i=0;i<6;i++){tick({active:false},1);tick({},1);}
  assert.equal(h.reads.quota,1);
  tick({},18);assert.equal(h.reads.quota,2);
});

test('a read interrupted while hidden is retried on the next display',async()=>{
  const {h,tick}=await fixture();tick({},1);
  tick({active:false},1);h.run('reader.interrupted=true');
  tick({},1);
  assert.equal(h.reads.quota,2);
});

test('returning to the app immediately presents an in-flight result completed while hidden',async()=>{
  const {h,tick}=await fixture();
  tick({},1);tick({active:false},1);
  h.run(`const messages=[];
    win.webContents.send=(name,value)=>{if(name==='quota')messages.push(value);};
    reader.snapshot={windows:[{remainingPercent:42}]};`);
  tick({},1);
  assert.equal(h.run('messages.at(-1).windows[0].remainingPercent'),42);
  assert.equal(h.reads.quota,1);
});

test('a very tall composer leaves a usable strip and restores the previous portrait automatically',async()=>{
  const {h,send,rect}=await fixture();
  const bounds={width:800,height:150},composer={x:0,y:16,width:800,height:104,viewportWidth:800,viewportHeight:150};
  send({bounds});await h.ipc('panel-dock',true);
  h.ipc('character-size',{contentWidth:700,contentHeight:500,targetHeight:420});
  const normal=rect();h.reset();
  send({bounds,composer});const strip=rect();
  assert.equal(strip.x+strip.width,776);assert.ok(strip.height>=14&&strip.y+strip.height<=16);
  assert.equal(h.run('hitRegion(region,765,7)'),true);
  assert.equal(h.layouts.at(-1).value.temporaryBar,true);
  send({bounds});assert.deepEqual(rect(),normal);
  assert.ok(!h.layouts.at(-1).value.temporaryBar);
  assert.ok(!h.writes.some(w=>w.file==='panel-preferences.json'));
});
