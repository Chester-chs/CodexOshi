// Real macOS Electron main process, preload and renderer. Only the Codex window
// observations and account boundary use fixtures. A separate check probes Swift.
const {app,BrowserWindow,screen}=require('electron');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {parseState,follow}=require('../desktop/macos/follower.cjs');
const {EventEmitter}=require('node:events');
assert.equal(process.platform,'darwin');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oshi-mac-'));
process.env.CODEX_HOME=root;
const data=path.join(root,'codexoshi-macos');
fs.mkdirSync(data);
fs.writeFileSync(path.join(data,'panel-preferences.json'),JSON.stringify({language:'en-US',width:480,height:560,widgetEnabled:true,dockBottomRight:true}));
process.argv.push('--data',data);
let observations,paused=0;
const observer=new EventEmitter();
observer.stdout=Object.assign(new EventEmitter(),{setEncoding(){}});
observer.kill=()=>clearInterval(observations);
let sample={mode:'hidden'};
const emit=()=>observer.stdout.emit('data',JSON.stringify(sample)+'\n');
const observe=state=>{sample=state;emit();};
require('../desktop/macos/follower.cjs').follow=options=>{
  observations=setInterval(emit,250);
  return follow({...options,startObserver:()=>observer});
};
require('../runtime/quota.cjs').QuotaReader=class {
  constructor(){this.snapshot={windows:[{label:'Weekly',remainingPercent:100}]};}
  async refresh(){return this.snapshot;}
  pause(){paused++;}
};
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(check,message){
  const end=Date.now()+8000;
  while(!await check()){
    if(Date.now()>end)throw Error(message);
    await delay(40);
  }
}
function fail(error){console.error(error);app.exit(1);}
process.on('uncaughtException',fail);
process.on('unhandledRejection',fail);
setTimeout(()=>fail(Error('macOS UI smoke timed out')),45000).unref();
require('../desktop/main.cjs');
(async()=>{
  await app.whenReady();
  const win=BrowserWindow.getAllWindows()[0],wc=win.webContents;
  wc.setAudioMuted(true);
  const js=code=>wc.executeJavaScript(code);
  const state=()=>JSON.parse(fs.readFileSync(path.join(data,'window-state.json'),'utf8'));
  await until(()=>observations&&fs.existsSync(path.join(data,'window-state.json'))&&!wc.isLoading(),'renderer did not start');
  assert.equal(win.isVisible(),false);
  const area=screen.getPrimaryDisplay().workArea;
  const bounds={x:area.x,y:area.y,width:Math.min(area.width,1000),height:Math.min(area.height,720)};
  const active={mode:'attached',bounds};
  assert.ok(parseState(JSON.stringify(active)).visible);
  observe(active);
  await until(()=>win.isVisible()&&js("Boolean(document.querySelector('#character-canvas')?.dataset.source && document.querySelector('#status')?.textContent==='100%')"),'portrait or 100% did not render');
  assert.equal((await js('window.widget.updateRead()')).status,'manual');
  assert.equal((await js('window.widget.updateStart()')).ok,false);
  assert.ok(!fs.existsSync(path.join(data,'bridge.json')));
  assert.ok(await js("document.getElementById('status').scrollWidth<=document.getElementById('status').clientWidth"));
  const image=await wc.capturePage();
  assert.ok(!image.isEmpty()&&image.toBitmap().some(value=>value!==0),'empty widget capture');
  const bar=()=>js("JSON.stringify(document.querySelector('.compact-line').getBoundingClientRect())");
  const point=()=>js("(()=>{const r=document.querySelector('#character-canvas').getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()");
  win.focus();
  const input=(type,p,modifiers=[])=>wc.sendInputEvent({type,...p,button:'left',clickCount:1,modifiers});
  const at=await point(),position=await bar();
  input('mouseMove',at);input('mouseDown',at);
  await until(()=>js("document.querySelector('#character-canvas').getAnimations().some(a=>a.effect.getTiming().duration===75)"),'press feedback did not start');
  await delay(120);
  assert.equal(await bar(),position);
  assert.equal(state().clicks,0);
  input('mouseUp',at);
  await until(()=>state().clicks===1&&js("!document.querySelector('#speech').hidden"),'portrait click did not open dialogue');
  await until(()=>js("document.querySelector('#character-canvas').getAnimations().length===0"),'portrait did not spring back');
  assert.equal(await bar(),position);
  assert.equal(state().speechIndex,0);
  await js("document.querySelector('#speech').click()");
  await until(()=>state().speechIndex===1,'bubble click did not advance');
  await js("document.querySelector('#settings-open').click()");
  await until(()=>js("!document.querySelector('#details').hidden"),'settings failed to open');
  await js("document.querySelector('#character-tab').click()");
  assert.equal(await js("document.querySelector('#character-tab').getAttribute('aria-selected')"),'true');
  await js("document.querySelector('#close').click()");
  await until(()=>js("document.querySelector('#details').hidden"),'settings failed to close');
  await js("document.querySelector('#settings-open').click()");
  await until(()=>js("!document.querySelector('#details').hidden && document.querySelector('#quota-tab').getAttribute('aria-selected')==='true'"),'settings should reopen on quota');
  await js("document.querySelector('#close').click()");
  await until(()=>!state().expanded,'settings stayed open');
  const pinned=state().region[0];
  await js("document.querySelector('#resident-dock').click()");
  await until(()=>js("window.widget.panelPreferencesRead().then(p=>p.dockBottomRight===false)"),'unpin failed');
  assert.deepEqual(state().region[0],pinned);
  await until(()=>js("document.querySelector('#widget').style.cursor==='grab' && !document.querySelector('#resident-dock').disabled"),'renderer did not unlock');
  await js("window.dragEvents=[];for(const type of ['pointerdown','pointermove','pointerup','pointercancel'])document.addEventListener(type,e=>{window.dragEvents.push([type,e.target.id,e.clientX,e.clientY]);if(window.dragEvents.length>12)window.dragEvents.shift()},true)");
  const from=await point(),to={x:from.x-85,y:from.y-25};
  input('mouseMove',from);input('mouseDown',from);
  input('mouseMove',to,['leftButtonDown']);input('mouseUp',to);
  const checkDrag=async x=>{
    try{await until(()=>!state().dragging&&state().widget.x===x,'drag lost the final pointer position');}
    catch(error){console.error({expectedX:x,widget:state().widget,events:await js('window.dragEvents')});throw error;}
  };
  await checkDrag(pinned.x-85);
  assert.equal(state().widget.y,pinned.y-25);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(data,'position.json'),'utf8')),state().widget);
  await until(()=>js("!document.querySelector('#resident-dock').disabled && document.querySelector('#widget').getBoundingClientRect().x==="+(pinned.x-85)),'drag did not settle');
  const quick=await point();
  input('mouseDown',quick);input('mouseUp',{...quick,x:quick.x-30});
  await checkDrag(pinned.x-115);
  assert.equal(state().clicks,1,'drag counted as a click');
  observe({mode:'hidden'});
  await until(()=>!win.isVisible()&&paused>0,'hidden host did not pause');
  observe({mode:'permission'});
  await until(()=>win.isVisible()&&state().viewport.width===area.width,'foreground desktop fallback failed');
  observe(active);
  await until(()=>win.isVisible()&&state().viewport.width===bounds.width,'return to host failed');
  console.log(JSON.stringify({platform:process.platform,arch:process.arch,engine:process.versions.electron,render:image.getSize(),press:true,dialogue:true,pin:true,drag:true,settings:true,hideResume:true,manualUpdate:true}));
  app.quit();
})().catch(fail);
