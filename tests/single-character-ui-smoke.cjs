// Actual main/preload/renderer and geometric white-dress fixture; no account reads.
const {app,BrowserWindow,dialog,screen}=require('electron'),fs=require('node:fs'),path=require('node:path'),net=require('node:net'),Module=require('node:module'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const output=process.argv[process.argv.indexOf('--output')+1],data=path.join(output,'data'),role=path.join(data,'characters','白裙几何');fs.mkdirSync(role,{recursive:true});
const fixture=path.resolve(__dirname,'fixtures/portrait-white.png');fs.copyFileSync(fixture,path.join(role,'tired.png'));
fs.writeFileSync(path.join(role,'settings.json'),JSON.stringify({background:true,zoom:1,x:0,y:0,targetHeight:280,images:{tired:'tired.png'},notes:'preserve legacy'}));fs.writeFileSync(path.join(data,'characters','active.json'),'{"name":"白裙几何"}');
fs.writeFileSync(path.join(data,'panel-preferences.json'),JSON.stringify({width:480,height:560,language:'zh-CN',widgetEnabled:true,dockBottomRight:false}));
// Start every run with the tired-only legacy fixture, not a previously uploaded portrait.
process.argv.push('--data',data);const originalLoad=Module._load;
Module._load=function(name,parent,...args){if(name==='../runtime/quota.cjs')return {QuotaReader:class{constructor(){this.snapshot={windows:[{remainingPercent:80,label:'每周限额'}]};}async refresh(){return this.snapshot;}}};if(name==='node:worker_threads')return {Worker:class extends EventEmitter{postMessage(){}terminate(){}}};return originalLoad.call(this,name,parent,...args);};
app.whenReady().then(()=>{screen.getDisplayMatching=()=>({workAreaSize:{width:900,height:700}});});
const shapes=[],nativeShape=BrowserWindow.prototype.setShape;BrowserWindow.prototype.setShape=function(value){shapes.push(JSON.stringify(value));return nativeShape.call(this,value);};
const filename=path.resolve(__dirname,'../desktop/main.cjs'),main=new Module(filename,module);main.filename=filename;main.paths=Module._nodeModulePaths(path.dirname(filename));BrowserWindow.prototype.showInactive=function(){};main._compile(fs.readFileSync(filename,'utf8'),filename);
const delay=ms=>new Promise(r=>setTimeout(r,ms)),state=()=>JSON.parse(fs.readFileSync(path.join(data,'window-state.json'),'utf8'));
(async()=>{
  await app.whenReady();let bridge;const deadline=Date.now()+8000;while(!bridge){try{const q=JSON.parse(fs.readFileSync(path.join(data,'bridge.json'),'utf8'));if(q.pid===process.pid)bridge=q;}catch{}if(Date.now()>deadline)throw Error('No new bridge');await delay(20);}
  const socket=net.connect('\\\\.\\pipe\\'+bridge.pipe);await new Promise((resolve,reject)=>{socket.once('connect',resolve);socket.once('error',reject);});socket.on('error',()=>{});
  const send=()=>socket.write(JSON.stringify({token:bridge.token,state:{hostAlive:true,attached:true,visible:true,modal:false,dpi:96,bounds:{width:900,height:700}}})+'\n');send();let heartbeat=setInterval(send,150);
  const win=BrowserWindow.getAllWindows()[0],js=code=>win.webContents.executeJavaScript(code);
  win.webContents.setAudioMuted(true);
  async function capture(name){await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});await delay(60);fs.writeFileSync(path.join(output,name),(await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG());}
  await delay(700);await js(`document.querySelector('#character-tab').click()`);
  const decodedDeadline=Date.now()+4000;while(!(await js(`document.querySelector('#character-canvas').dataset.source||''`)).includes('tired.png')&&Date.now()<decodedDeadline)await delay(40);
  const initial=await js(`({source:document.querySelector('#character-canvas').dataset.source,uploads:document.querySelectorAll('.upload-character').length,pixels:document.querySelector('#character-canvas').toDataURL(),filter:getComputedStyle(document.querySelector('#character-canvas')).filter})`);
  fs.writeFileSync(path.join(output,'initial-debug.json'),JSON.stringify({...initial,pixels:undefined,roles:await js(`document.querySelector('#character-list').textContent`),error:await js(`document.querySelector('#character-error').textContent`),processing:await js(`document.querySelector('#character-processing').textContent`)},null,2));
  assert.match(initial.source,/tired\.png/,'tired-only legacy portrait must really decode');assert.equal(initial.uploads,1);
  const quotaCases=[];for(const [remaining,tone]of [[80,'normal'],[20,'orange'],[11,'orange'],[10,'red'],[0,'red']]){
    win.webContents.send('quota',{windows:[{remainingPercent:remaining,label:'每周限额'}]});await delay(80);
    const q=await js(`({source:document.querySelector('#character-canvas').dataset.source,pixels:document.querySelector('#character-canvas').toDataURL(),filter:getComputedStyle(document.querySelector('#character-canvas')).filter,tone:document.querySelector('#compact-track').className,text:document.querySelector('#status').textContent})`);
    assert.equal(q.source,initial.source);assert.equal(q.pixels,initial.pixels);assert.equal(q.filter,initial.filter);assert.ok(q.tone.includes(tone));assert.equal(q.text,remaining+'%');quotaCases.push({remaining,tone:q.tone,source:q.source});
  }
  win.webContents.send('quota',{windows:[]});await delay(80);assert.equal(await js(`document.querySelector('#character-canvas').dataset.source`),initial.source);
  win.webContents.send('quota',{windows:[{remainingPercent:80,label:'每周限额'}]});
  // Click feedback must use actual pointer events and preserve the normal toggle.
  await capture('resident-before.png');clearInterval(heartbeat);heartbeat=null;
  const before=state(),r=before.region[0];
  const input=type=>win.webContents.sendInputEvent({type,x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2),button:'left',clickCount:1});
  const metrics=()=>js(`(()=>{
    const c=document.querySelector('#character-canvas'),a=c.getAnimations()[0],cs=getComputedStyle(c);
    const bar=document.querySelector('.compact-line').getBoundingClientRect(),rect=c.getBoundingClientRect();
    const matrix=new DOMMatrixReadOnly(cs.transform==='none'?undefined:cs.transform);
    const origin=cs.transformOrigin.split(' ').map(parseFloat);
    return {duration:a?.effect.getTiming().duration,transform:cs.transform,sx:matrix.a,sy:matrix.d,
      foot:rect.top+origin[1]*matrix.d,opacity:Number(cs.opacity),bar:[bar.x,bar.y,bar.width,bar.height]};
  })()`);
  const idle=await metrics();input('mouseMove');input('mouseDown');
  await delay(160);
  const pressed=await metrics();
  assert.equal(pressed.duration,75);assert.equal(state().clicks,before.clicks);
  assert.deepEqual(pressed.bar,idle.bar);
  if(pressed.opacity===1){
    assert.ok(Math.abs(pressed.sy-.88)<.002&&pressed.sx>1&&pressed.sx<=1.051);
    assert.ok(Math.abs(pressed.foot-idle.foot)<.5,'press must keep the feet planted');
  }else assert.ok(pressed.opacity<.9,'reduced motion uses opacity');
  input('mouseUp');await delay(45);
  const animation=await metrics();assert.equal(animation.duration,220);assert.deepEqual(animation.bar,idle.bar);
  const during=state(),shapeStart=shapes.length;assert.equal(during.clicks,before.clicks+1);assert.equal(during.speechVisible,true);await capture('resident-feedback.png');
  for(let i=0;i<4;i++){await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});await delay(60);}
  const after=state(),restored=await js(`({transform:getComputedStyle(document.querySelector('#character-canvas')).transform,running:document.querySelector('#character-canvas').getAnimations().length})`),shapeCallsDuringAnimation=shapes.length-shapeStart;assert.equal(restored.transform,'none');assert.equal(restored.running,0);assert.deepEqual(after.region,during.region);assert.equal(shapeCallsDuringAnimation,0,'animation itself must not call setShape');
  send();heartbeat=setInterval(send,150);
  input('mouseDown');input('mouseUp');await delay(40);
  const quick=await metrics();assert.ok(quick.sy<.98||quick.opacity<.95,'quick tap must have visible feedback');
  input('mouseDown');input('mouseUp');
  for(let i=0;i<8;i++){await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});await delay(55);}
  assert.equal((await metrics()).transform,'none');
  assert.equal(state().clicks,before.clicks+3,'one dialogue per click');
  assert.deepEqual((await metrics()).bar,idle.bar);
  // A very quick drag can be coalesced into down/up with no pointermove.
  const dragStart=state().widget,clicksBeforeDrag=state().clicks;
  const drop={x:Math.round(r.x+r.width/2)-65,y:Math.round(r.y+r.height/2)-20};
  input('mouseDown');win.webContents.sendInputEvent({type:'mouseUp',...drop,button:'left',clickCount:1});
  await delay(200);
  assert.equal(state().clicks,clicksBeforeDrag,'fast drag must not become a click');
  assert.equal(state().widget.x,dragStart.x-65,'last pointer position must be applied on release');
  await js('window.widget.resetPosition()');await delay(100);
  // Keep all existing settings; exercise the actual single upload button/dialog/IPC.
  dialog.showOpenDialog=async()=>({canceled:false,filePaths:[fixture]});await js(`window.widget.openSettings()`);await delay(150);await js(`document.querySelector('#character-tab').click();document.querySelector('.upload-character').click();`);await delay(400);
  const selectedName=JSON.parse(fs.readFileSync(path.join(data,'characters','active.json'),'utf8')).name,selectedRole=path.join(data,'characters',selectedName);assert.notEqual(selectedName,'白裙几何');
  const settings=[];for(const h of [180,280,420]){await js(`(()=>{const s=document.querySelector('#character-size');s.value='${h}';s.dispatchEvent(new Event('input',{bubbles:true}));})()`);await delay(500);assert.equal(state().region[0].height,h);assert.equal(JSON.parse(fs.readFileSync(path.join(selectedRole,'settings.json'),'utf8')).targetHeight,h);settings.push(h);}
  await js(`(()=>{const b=document.querySelector('#character-background');b.checked=false;b.dispatchEvent(new Event('change'));})()`);await delay(500);
  assert.equal(await js(`document.querySelector('#character-zoom')`),null);
  const metadata=JSON.parse(fs.readFileSync(path.join(selectedRole,'settings.json'),'utf8')),legacy=JSON.parse(fs.readFileSync(path.join(role,'settings.json'),'utf8'));assert.equal(metadata.background,false);assert.equal(metadata.zoom,1);assert.equal(metadata.targetHeight,420);assert.ok(metadata.portrait);assert.equal(legacy.images.tired,'tired.png');assert.equal(legacy.notes,'preserve legacy');assert.deepEqual(fs.readFileSync(path.join(role,'tired.png')),fs.readFileSync(fixture));
  const previewPoint=await js(`(()=>{const c=document.querySelector('#character-processed');c.scrollIntoView({block:'center'});const r=c.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});
  win.webContents.sendInputEvent({type:'mouseDown',...previewPoint,button:'left',clickCount:1});win.webContents.sendInputEvent({type:'mouseMove',x:previewPoint.x+20,y:previewPoint.y+10,button:'left'});win.webContents.sendInputEvent({type:'mouseUp',x:previewPoint.x+20,y:previewPoint.y+10,button:'left',clickCount:1});await delay(500);
  const pan=JSON.parse(fs.readFileSync(path.join(selectedRole,'settings.json'),'utf8'));assert.ok(pan.x>0&&pan.y>0,'real preview drag must persist framing');
  await js(`document.querySelector('#character-reset').click()`);await delay(500);
  await js(`(()=>{const s=document.querySelector('#character-size');s.value='280';s.dispatchEvent(new Event('input',{bubbles:true}));})()`);await delay(500);assert.equal(state().region[0].height,280);
  await js(`(()=>{const b=document.querySelector('#character-background');b.checked=true;b.dispatchEvent(new Event('change'));})()`);await delay(500);
  await js(`document.querySelector('#position-reset').click()`);await delay(80);const reset=state();assert.equal(reset.widget.x,900-reset.region[0].width-24);assert.equal(reset.widget.y,700-reset.region[0].height-24);
  // Screenshot presents the single settings panel using only the free geometric fixture.
  await js(`document.querySelector('#details').scrollTop=0`);await capture('single-settings.png');await js(`document.querySelector('#details').scrollTop=document.querySelector('#details').scrollHeight`);await capture('single-settings-bottom.png');
  const result={initial:{source:initial.source,uploads:initial.uploads},quotaCases,idle,pressed,quick,animation,beforeRegion:before.region,duringRegion:during.region,afterRegion:after.region,restored,shapeCallsDuringAnimation,settings,metadata,pan:{x:pan.x,y:pan.y},reset:reset.widget,hidden:!win.isVisible(),passed:true};
  fs.writeFileSync(path.join(output,'single-character-ui.json'),JSON.stringify(result,null,2));clearInterval(heartbeat);socket.destroy();app.quit();
})().catch(e=>{fs.writeFileSync(path.join(output,'error.txt'),e.stack);app.exit(1);});
