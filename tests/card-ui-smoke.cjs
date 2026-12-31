const {app,BrowserWindow,nativeTheme,ipcMain}=require('electron'),fs=require('node:fs'),path=require('node:path'),net=require('node:net'),Module=require('node:module'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const restart=process.argv.includes('--restart');const output=path.resolve(process.argv[process.argv.indexOf('--output')+1]),data=path.join(output,'data'),source=path.resolve(__dirname,'..'),role=path.join(data,'characters','白裙几何');fs.mkdirSync(role,{recursive:true});
fs.copyFileSync(path.join(__dirname,'fixtures/portrait-white.png'),path.join(role,'tired.png'));fs.writeFileSync(path.join(role,'settings.json'),JSON.stringify({images:{tired:'tired.png'},targetHeight:280}));fs.writeFileSync(path.join(data,'characters','active.json'),'{"name":"白裙几何"}');
const quota={resetCredits:{availableCount:2,observedAt:Date.now(),stale:false},windows:[{remainingPercent:72,label:'5 小时限额'},{remainingPercent:55,label:'每周限额',resetAt:Math.floor(Date.now()/1000)+3600}],planType:'plus',source:'http',observedAt:Date.now()},tokens=require('./token-fixture.cjs')();
process.argv.push('--data',data);const load=Module._load;Module._load=function(name,parent,...args){if(name==='../runtime/quota.cjs')return {QuotaReader:class{constructor(){this.snapshot=quota;}async refresh(){return quota;}}};if(name==='node:worker_threads')return {Worker:class extends EventEmitter{postMessage(){queueMicrotask(()=>this.emit('message',{type:'tokens',value:tokens}));}terminate(){}}};return load.call(this,name,parent,...args);};
const handlers=new Map(),nativeHandle=ipcMain.handle.bind(ipcMain);ipcMain.handle=(name,callback)=>{handlers.set(name,callback);nativeHandle(name,callback);};
const shapes=[],setShape=BrowserWindow.prototype.setShape;BrowserWindow.prototype.setShape=function(value){shapes.push(value);return setShape.call(this,value);};BrowserWindow.prototype.showInactive=function(){};require('../desktop/main.cjs');
if(!restart)for(const file of ['panel-preferences.json','dialogue-preferences.json'])try{fs.unlinkSync(path.join(data,file));}catch(e){if(e.code!=='ENOENT')throw e;}
const delay=ms=>new Promise(r=>setTimeout(r,ms)),state=()=>JSON.parse(fs.readFileSync(path.join(data,'window-state.json'),'utf8'));
(async()=>{
  await app.whenReady();let bridge;for(let n=0;n<250&&!bridge;n++){try{const b=JSON.parse(fs.readFileSync(path.join(data,'bridge.json'),'utf8'));if(b.pid===process.pid)bridge=b;}catch{}await delay(20);}assert.ok(bridge);
  const socket=net.connect('\\\\.\\pipe\\'+bridge.pipe);await new Promise((r,j)=>{socket.once('connect',r);socket.once('error',j);});let dimensions={width:1200,height:1000};const send=()=>socket.write(JSON.stringify({token:bridge.token,state:{hostAlive:true,attached:true,visible:true,dpi:96,bounds:dimensions}})+'\n');send();const heartbeat=setInterval(send,500);
  const win=BrowserWindow.getAllWindows()[0],js=code=>win.webContents.executeJavaScript(code);
  async function waitFor(code){const deadline=Date.now()+5000;while(!(await js(code))){if(Date.now()>deadline)throw Error('UI condition timed out: '+code);await delay(25);}}
  await waitFor(`document.querySelector('#character-canvas').dataset.source?.includes('tired.png')`);await delay(200);
  win.webContents.send('quota',{...quota,stale:true,observedAt:Date.now()-300000});
  await waitFor(`document.querySelector('#freshness')?.textContent==='${restart?'Stale':'旧数据'}'`);
  assert.equal(await js(`document.querySelector('#status').textContent`),'55%');
  win.webContents.send('quota',quota);
  await waitFor(`document.querySelector('#freshness')?.hidden===true`);
  assert.equal((await js('window.widget.panelDock(false)')).ok,true);await delay(100);
  assert.equal(await js(`document.querySelector('#voice-enabled')`),null);
  assert.equal(await js(`typeof window.widget.panelVoice`),'undefined');
  await js(`window.widget.gesture({type:'drag',x:950,y:500});window.widget.gesture({type:'end'})`);await delay(120);
  const portrait=state().region[0];
  async function clickAt(x,y){win.webContents.sendInputEvent({type:'mouseMove',x,y});win.webContents.sendInputEvent({type:'mouseDown',x,y,button:'left',clickCount:1});await delay(30);win.webContents.sendInputEvent({type:'mouseUp',x,y,button:'left',clickCount:1});await delay(150);}
  await clickAt(portrait.x+Math.round(portrait.width/2),portrait.y+80);
  // Hidden Chromium can defer first input delivery beyond a fixed sleep. Wait
  // for the actual renderer response, rather than racing the state-file read.
  await waitFor(`!document.querySelector('#speech').hidden`);
  assert.equal(state().expanded,false);assert.equal(state().speechVisible,true);assert.equal(state().speechIndex,0);assert.equal(state().region[1].width,280);
  assert.ok((await js(`document.querySelector('#speech-text').textContent`)).includes(restart?'测试称呼':'主人'));assert.match(await js(`document.querySelector('#speech-credits').textContent`),/2/);
  const resetQuota=(seconds,stale=false)=>({...quota,stale,windows:[{...quota.windows[1],resetAt:Date.now()/1000+seconds}]});
  win.webContents.send('quota',resetQuota(23,!restart));
  if(restart){
    await waitFor(`/^Resets in [0-9]+s$/.test(document.querySelector('#speech-reset').textContent)`);
  }else{
    await waitFor(`document.querySelector('#speech-text').textContent.includes('秒')&&document.querySelector('#speech-reset').textContent==='数据待更新'`);
  }
  assert.equal(await js(`document.querySelector('#speech-reset').hidden`),false);
  if(!restart){
    win.webContents.send('quota',resetQuota(-1));
    await waitFor(`document.querySelector('#speech-text').textContent.includes('等待更新')`);
    assert.equal(await js(`document.querySelector('#status').textContent`),'55%');
    assert.equal(await js(`document.querySelector('#speech-reset').hidden`),true);
    assert.match(await js(`document.querySelector('#widget').title`),/等待更新/);
  }
  win.webContents.send('quota',quota);
  await waitFor(`document.querySelector('#widget').title.includes('${restart?'Live quota':'实时额度'}')`);
  const r=state().region[1];
  async function captureSpeech(name){await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});await delay(80);const full=await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true}),[w,h]=win.getContentSize();fs.writeFileSync(path.join(output,name),full.resize({width:w*2,height:h*2}).crop({x:r.x*2,y:r.y*2,width:r.width*2,height:r.height*2}).toPNG());}
  await captureSpeech('speech.png');
  await clickAt(portrait.x+Math.round(portrait.width/2),portrait.y+80);assert.equal(state().speechIndex,0);
  await clickAt(r.x+140,r.y+66);assert.equal(state().speechIndex,1);assert.match(await js(`document.querySelector('#speech-text').textContent`),restart?/every step counts/:/每一步都算数/);
  assert.equal(await js(`getComputedStyle(document.querySelector('.speech-data')).display`),'none','Second dialogue must not show countdown or reset cards');
  await captureSpeech('speech-second.png');
  const typography=await js(`(()=>{const s=getComputedStyle(document.querySelector('#speech-text'));return {family:s.fontFamily,weight:s.fontWeight,size:s.fontSize}})()`);
  assert.match(typography.family,/Noto Sans SC/);assert.equal(typography.weight,'500');assert.equal(typography.size,'17px');
  const cloud=await js(`(()=>{const s=document.querySelector('#speech'),svg=s.querySelector('.speech-cloud'),p=svg?.querySelector('path');return {paths:svg?.querySelectorAll('path').length,decorative:svg?.getAttribute('aria-hidden'),pointerEvents:svg&&getComputedStyle(svg).pointerEvents,before:getComputedStyle(s,'::before').display,viewBox:svg?.getAttribute('viewBox'),d:p?.getAttribute('d')}})()`);
  assert.equal(cloud.paths,1);assert.equal(cloud.decorative,'true');assert.equal(cloud.pointerEvents,'none');assert.equal(cloud.before,'none');assert.equal(cloud.viewBox,'0 0 280 152');assert.match(cloud.d,/L189 140/);
  assert.deepEqual(state().region[1],r,'Dialogue text and typography must not resize the bubble region');
  await clickAt(portrait.x+Math.round(portrait.width/2),portrait.y+80);assert.equal(state().speechIndex,0);
  assert.equal(await js(`getComputedStyle(document.querySelector('.speech-data')).display`),'flex','First dialogue must restore reset details');
  async function dismissSpeech(){socket.write(JSON.stringify({token:bridge.token,state:{hostAlive:true,attached:true,visible:true,dpi:96,bounds:dimensions,outsideClick:true}})+'\n');await delay(150);assert.equal(state().speechVisible,false);}
  await dismissSpeech();await clickAt(portrait.x+Math.round(portrait.width/2),portrait.y+80);assert.equal(state().speechIndex,0);assert.equal(await js(`getComputedStyle(document.querySelector('.speech-data')).display`),'flex');
  await clickAt(r.x+140,r.y+66);assert.equal(state().speechIndex,1);
  await dismissSpeech();await clickAt(portrait.x+Math.round(portrait.width/2),portrait.y+80);assert.equal(state().speechIndex,0);assert.equal(await js(`getComputedStyle(document.querySelector('.speech-data')).display`),'flex');
  const gear=await js(`(()=>{const r=document.querySelector('#settings-open').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);await clickAt(gear.x,gear.y);
  assert.equal(state().expanded,true);assert.equal(state().speechVisible,false);assert.equal(state().clicks,5);
  await waitFor(`document.querySelector('#keyboard-mode').getAttribute('aria-pressed')==='true'`);
  assert.equal(await js(`document.activeElement?.id`),'quota-tab');assert.equal(state().textEditing,true);
  await waitFor(`document.querySelector('.reset-local')?.textContent.includes('${restart?'Local time':'本机时间'}')`);
  win.webContents.send('quota',resetQuota(-1));
  await waitFor(`document.querySelector('#metadata').textContent.includes('${restart?'Waiting for update':'等待更新'}')`);
  assert.equal(await js(`document.querySelector('.reset-local')`),null);
  win.webContents.send('quota',quota);
  await waitFor(`document.querySelector('.reset-local')!==null`);
  socket.write(JSON.stringify({token:bridge.token,state:{hostAlive:true,attached:true,visible:true,dpi:96,bounds:dimensions,outsideClick:true}})+'\n');await delay(150);assert.equal(state().expanded,false);await clickAt(gear.x,gear.y);
  await js(`window.widget.gesture({type:'drag',x:950,y:80});window.widget.gesture({type:'end'})`);await waitFor(`!document.querySelector('#details').hidden`);await delay(100);
  async function capture(name){await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});await delay(80);const r=state().region[1];fs.writeFileSync(path.join(output,name),(await win.webContents.capturePage(r,{stayHidden:true,stayAwake:true})).toPNG());}
  if(restart){await waitFor(`document.documentElement.lang==='en-US'`);const r=state().region[1];assert.equal(r.width,640);assert.equal(r.height,720);fs.writeFileSync(path.join(output,'restart.json'),JSON.stringify({passed:true,pid:process.pid,size:{width:r.width,height:r.height},language:await js(`document.documentElement.lang`),address:JSON.parse(fs.readFileSync(path.join(data,'dialogue-preferences.json'),'utf8')).address},null,2));clearInterval(heartbeat);socket.destroy();app.quit();return;}
  assert.equal(await handlers.get('panel-preferences-read')({sender:{}}),null);assert.deepEqual(await handlers.get('panel-language')({sender:{}},'en-US'),{ok:false});assert.deepEqual(await handlers.get('panel-language')({sender:win.webContents},'invalid'),{ok:false});
  const initial=await js(`(()=>{const close=document.querySelector('#close').getBoundingClientRect(),nav=document.querySelector('nav').getBoundingClientRect(),details=document.querySelector('#details').getBoundingClientRect(),tabs=[...document.querySelectorAll('nav button')].map(b=>({width:b.getBoundingClientRect().width,height:b.getBoundingClientRect().height,overflow:b.scrollWidth>b.clientWidth}));return {close:{width:close.width,height:close.height,y:close.y},nav:{width:nav.width},details:{width:details.width},tabs,handle:Boolean(document.querySelector('#panel-resize')),language:document.querySelector('#language-select').value};})()`);
  assert.equal(initial.close.width,44);assert.equal(initial.close.height,44);assert.ok(initial.nav.width>=initial.details.width-40);assert.ok(initial.tabs.every(t=>t.height>=40&&!t.overflow));assert.ok(initial.tabs.every(t=>Math.abs(t.width-initial.tabs[0].width)<1));assert.equal(initial.handle,true);assert.equal(initial.language,'zh-CN');await capture('card-zh.png');await js(`window.resizeEvents=[];for(const kind of ['pointerdown','pointermove','pointerup','lostpointercapture','pointercancel'])document.addEventListener(kind,e=>resizeEvents.push({kind,x:e.clientX,y:e.clientY,buttons:e.buttons,target:e.target.id}),true)`);
  const languageWidths=await js(`[...document.querySelectorAll('#language-select button')].map(button=>button.getBoundingClientRect().width)`);
  assert.ok(Math.abs(languageWidths[0]-languageWidths[1])<1,`Language buttons have uneven widths: ${languageWidths}`);
  const inactiveBackground=await js(`getComputedStyle(document.querySelector('#language-select button[aria-pressed="false"]')).backgroundColor`);
  assert.notEqual(inactiveBackground,'rgba(0, 0, 0, 0)','Both language cells need their own visible, equally sized fill');
  const handle=await js(`(()=>{const r=document.querySelector('#panel-resize').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};})()`);
  win.webContents.sendInputEvent({type:'mouseMove',x:handle.x,y:handle.y});win.webContents.sendInputEvent({type:'mouseDown',x:handle.x,y:handle.y,button:'left',clickCount:1});
  for(let n=1;n<=10;n++){win.webContents.sendInputEvent({type:'mouseMove',x:handle.x-14*n,y:handle.y+16*n,modifiers:['leftbuttondown']});await delay(20);}
  await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});await delay(80);await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});const movedCorner=await js(`(()=>{const r=document.querySelector('#panel-resize').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);assert.ok(Math.abs(movedCorner.x-(handle.x-140))<2,JSON.stringify({handle,movedCorner,region:state().region}));assert.ok(Math.abs(movedCorner.y-(handle.y+160))<2,JSON.stringify({handle,movedCorner,region:state().region}));win.webContents.sendInputEvent({type:'mouseUp',x:handle.x-140,y:handle.y+160,button:'left',clickCount:1});fs.writeFileSync(path.join(output,'resize-events.json'),JSON.stringify(await js(`(async()=>({events:resizeEvents,size:document.querySelector('#details').getBoundingClientRect().toJSON(),base:getComputedStyle(document.querySelector('#details')).backgroundColor,preferences:await window.widget.panelPreferencesRead()}))()`),null,2));await waitFor(`document.querySelector('#details').getBoundingClientRect().width===620&&document.querySelector('#details').getBoundingClientRect().height===720`);await delay(100);
  const saved=()=>JSON.parse(fs.readFileSync(path.join(data,'panel-preferences.json'),'utf8'));assert.deepEqual(saved(),{width:620,height:720,language:'zh-CN',dockBottomRight:false});await capture('card-large-zh.png');
  const langPoint=await js(`(()=>{const r=document.querySelector('[data-language="en-US"]').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);await clickAt(langPoint.x,langPoint.y);await waitFor(`document.documentElement.lang==='en-US'`);await delay(100);assert.equal(saved().language,'en-US');
  const tabs=await js(`[...document.querySelectorAll('nav button')].map(b=>b.textContent)`);assert.deepEqual(tabs,['Quota','Tokens','Character','Appearance']);assert.equal(await js(`document.querySelector('#cards article>strong').textContent`),'5-hour limit');await capture('card-en.png');
  // A hidden fixture deliberately does not run account or token polling.
  win.webContents.send('tokens',tokens);
  await js(`document.querySelector('#token-tab').click()`);assert.equal(await js(`document.querySelector('#token-range-label').textContent`),'Last 24 hours');await waitFor(`document.querySelectorAll('.chart-bar').length===24`);for(const [period,count]of [['days7',7],['days30',30]]){await js(`document.querySelector('[data-period="${period}"]').click()`);assert.equal(await js(`document.querySelectorAll('.chart-bar').length`),count);} await capture('card-token-en.png');
  await js(`document.querySelector('#character-tab').click()`);assert.equal(await js(`document.querySelector('#character-upload').compareDocumentPosition(document.querySelector('.dialogue-settings')) & Node.DOCUMENT_POSITION_FOLLOWING`),4);await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});await delay(100);await js(`window.wheelDetails=[];document.addEventListener('wheel',e=>wheelDetails.push({target:e.target.id,delta:e.deltaY,cancelled:e.defaultPrevented}),true)`);const body=await js(`(()=>{const r=document.querySelector('#panel-body').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);win.webContents.sendInputEvent({type:'mouseMove',x:body.x,y:body.y});await delay(50);win.webContents.sendInputEvent({type:'mouseWheel',x:body.x,y:body.y,deltaX:0,deltaY:-400,wheelTicksY:-400/120,canScroll:true});for(let n=0;n<4;n++){await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});await delay(100);}const wheelInfo=await js(`(()=>{const b=document.querySelector('#panel-body');return {top:b.scrollTop,height:b.scrollHeight,client:b.clientHeight,hit:document.elementFromPoint(${body.x},${body.y})?.id,events:wheelDetails}})()`);fs.writeFileSync(path.join(output,'wheel-debug.json'),JSON.stringify(wheelInfo));assert.ok(wheelInfo.top>0,JSON.stringify(wheelInfo));await js(`document.querySelector('#panel-body').scrollTop=10000`);await delay(50);assert.equal(await js(`document.querySelector('#character-upload').textContent`),'Upload portrait');assert.equal(await js(`document.querySelector('[data-i18n="自动去背景"]').textContent`),'Remove background');assert.ok((await js(`document.querySelector('#character-notice').textContent`)).startsWith('Use an image')); assert.equal(await js(`document.querySelector('#close').getBoundingClientRect().y`),initial.close.y);
  await js(`document.querySelector('#panel-body').scrollTop=0`);await capture('character-manager.png');
  assert.equal(await js(`document.querySelectorAll('#dialogue-first-presets button').length`),3);assert.equal(await js(`document.querySelectorAll('#dialogue-second-presets button').length`),4);
  const oldDialogue=await js(`window.widget.dialogueRead()`);
  const firstLine=()=>js(`document.querySelector('#dialogue-first').value`),secondLine=()=>js(`document.querySelector('#dialogue-second').value`);
  assert.equal(await firstLine(),'Master, your quota resets in {resetTime}.');
  assert.match(await secondLine(),/^Master, every step counts/);
  await js(`document.querySelector('#dialogue-first-presets [data-preset="brief"]').click();document.querySelector('#dialogue-second-presets [data-preset="rest"]').click()`);
  assert.match(await js(`document.querySelector('#dialogue-first').value`),/reset countdown/);assert.match(await js(`document.querySelector('#dialogue-second').value`),/Take a break/);assert.deepEqual(await js(`window.widget.dialogueRead()`),oldDialogue,'Presets must only fill the draft until Save');
  assert.equal(await js(`document.querySelector('#dialogue-second-presets [data-preset="rest"]').getAttribute('aria-pressed')`),'true');await js(`document.querySelector('#dialogue-second').value='my own message';document.querySelector('#dialogue-second').dispatchEvent(new Event('input'))`);assert.equal(await js(`document.querySelectorAll('#dialogue-second-presets [aria-pressed="true"]').length`),0);
  await js(`document.querySelector('[data-language="zh-CN"]').click()`);await waitFor(`document.documentElement.lang==='zh-CN'`);assert.equal(await js(`document.querySelector('#dialogue-second-presets [data-preset="rest"]').textContent`),'休息关怀');assert.equal(await secondLine(),'my own message');
  assert.equal(await firstLine(),'主人，重置倒计时：{重置时间}。');
  await js(`document.querySelector('[data-language="en-US"]').click()`);await waitFor(`document.documentElement.lang==='en-US'`);assert.equal(await secondLine(),'my own message');
  assert.equal(await firstLine(),'Master, reset countdown: {resetTime}.');
  assert.deepEqual(await js(`window.widget.dialogueRead()`),oldDialogue);
  await js(`document.querySelector('#dialogue-cancel').click()`);assert.match(await secondLine(),/^Master, every step counts/);
  assert.equal(await firstLine(),'Master, your quota resets in {resetTime}.');
  assert.equal(await js(`document.querySelector('#dialogue-address')`),null);await js(`document.querySelector('#dialogue-first').scrollIntoView({block:'center'});document.querySelector('#dialogue-first').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))`);await delay(100);assert.match(win.getTitle(),/Text editing/);assert.equal(await js(`document.querySelector('#dialogue-first').readOnly`),false);await js(`document.querySelector('#dialogue-first').select()`);win.webContents.sendInputEvent({type:'keyDown',keyCode:'A',modifiers:['control']});win.webContents.sendInputEvent({type:'keyUp',keyCode:'A',modifiers:['control']});await win.webContents.insertText('测试称呼，继续加油。');await js(`document.querySelector('#dialogue-save').click()`);await delay(150);assert.match(win.getTitle(),/Text editing/);const savedDialogue=JSON.parse(fs.readFileSync(path.join(data,'dialogue-preferences.json'),'utf8'));assert.equal(savedDialogue.address,'主人');assert.equal(savedDialogue.lines[0],'测试称呼，继续加油。');assert.equal(BrowserWindow.getAllWindows().length,1);await capture('inline-dialogue-en.png');await js(`document.querySelector('#dialogue-second-presets').scrollIntoView({block:'end'})`);await capture('dialogue-presets-en.png');await js(`document.querySelector('#dialogue-first').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))`);await delay(80);await win.webContents.insertText('测试草稿');await js(`document.querySelector('#dialogue-cancel').click()`);assert.match(win.getTitle(),/Text editing/);assert.equal(await js(`document.querySelector('#dialogue-first').value`),JSON.parse(fs.readFileSync(path.join(data,'dialogue-preferences.json'),'utf8')).lines[0]);
  assert.equal(savedDialogue.lines[1],oldDialogue.lines[1],'Saving the first line must preserve the second template');
  await js(`document.querySelector('#appearance-tab').click()`);await capture('card-appearance-en.png');assert.equal(await js(`document.querySelector('.palette-choice strong').textContent`),'Klein Blue');
  await js(`document.querySelector('#panel-resize').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}))`);await delay(100);assert.deepEqual(saved(),{width:640,height:720,language:'en-US',dockBottomRight:false});
  dimensions={width:320,height:250};send();await delay(100);for(const r of state().region)assert.ok(r.x>=8&&r.y>=8&&r.x+r.width<=296&&r.y+r.height<=226);assert.deepEqual(saved(),{width:640,height:720,language:'en-US',dockBottomRight:false});dimensions={width:1200,height:1000};send();await delay(100);
  await js(`document.querySelector('#character-tab').click()`);
  const panelBeforeCompact=state().region[1];
  // Free positioning still scales to the host relative to its display.
  const workArea=require('electron').screen.getDisplayMatching(win.getBounds()).workAreaSize;
  const residentScale=Math.min(1,dimensions.width/workArea.width,dimensions.height/workArea.height);
  await js(`document.querySelector('#compact-only').click()`);
  await waitFor(`document.querySelector('#character-stage').hidden===true`);
  assert.equal(state().region[0].height,Math.round(52*residentScale));assert.deepEqual(state().region[1],panelBeforeCompact);
  await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});await delay(160);
  fs.writeFileSync(path.join(output,'bar-only.png'),(await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true})).toPNG());
  await js(`document.querySelector('#compact-only').click()`);
  await waitFor(`document.querySelector('#character-stage').hidden===false`);
  assert.equal(state().region[0].height,Math.round(280*residentScale));
  assert.equal(await js(`document.querySelector('#keyboard-mode').getAttribute('aria-pressed')`),'true');
  await js(`document.querySelector('#character-tab').focus()`);
  await waitFor(`document.activeElement?.id==='character-tab'`);
  assert.equal(state().textEditing,true);
  await js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))`);
  assert.equal(await js(`document.activeElement.id`),'appearance-tab');
  assert.equal(await js(`document.querySelector('#appearance-tab').getAttribute('aria-selected')`),'true');
  await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
  await waitFor(`document.querySelector('#details').hidden`);assert.equal(state().textEditing,false);
  await js(`document.querySelector('#close').click()`);await waitFor(`document.querySelector('#details').hidden`);assert.equal(state().region.length,1);
  const result={passed:true,speech:{alternatesTwo:true,secondDialogueOnly:true,dismissalRestartsFirst:true,width:280,height:152,resetCredits:2,gearOnlySettings:true,outsideSignalDismisses:true},typography,close:initial.close,tabWidths:initial.tabs.map(t=>t.width),inlineEdit:{sameWindow:true,keyboardInput:true,saved:true,cancelRestores:true},presets:{first:3,second:4,draftOnly:true,customEditable:true,cancelRestores:true},resizeDirection:"outer-left drag left enlarges",pointerResize:{width:620,height:720},saved:saved(),languages:['zh-CN','en-US'],stickyClose:true,wheelScroll:true,smallViewportClamped:true,closeCollapses:true};fs.writeFileSync(path.join(output,'card-ui.json'),JSON.stringify(result,null,2));clearInterval(heartbeat);socket.destroy();app.quit();
})().catch(e=>{process.stderr.write(e.stack+'\n');app.exit(1);});
