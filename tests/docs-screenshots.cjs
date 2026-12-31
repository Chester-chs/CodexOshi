// Documentation-only renderer fixture: synthetic quota/token values and original demo artwork.
const {app,BrowserWindow,screen}=require('electron'),fs=require('node:fs'),path=require('node:path'),net=require('node:net'),Module=require('node:module');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const output=path.resolve(process.argv[process.argv.indexOf('--output')+1]);
const data=path.join(output,'data'),role=path.join(data,'characters','星簿');
fs.mkdirSync(role,{recursive:true});
const portrait='portrait-00000000000000000000000000000001.png';
fs.copyFileSync(path.join(__dirname,'../docs/images/demo-chibi.png'),path.join(role,portrait));
fs.writeFileSync(path.join(role,'settings.json'),JSON.stringify({portrait,targetHeight:360,background:false}));
fs.writeFileSync(path.join(data,'characters','active.json'),JSON.stringify({name:'星簿'}));
fs.writeFileSync(path.join(data,'appearance.json'),JSON.stringify({palette:'midnight'}));
fs.writeFileSync(path.join(data,'panel-preferences.json'),JSON.stringify({width:480,height:660,language:'en-US',clickSoundEnabled:false}));
const now=Date.now(),resetIn=minutes=>Math.ceil(now/60000+minutes)*60;
const quota={windows:[{remainingPercent:78,label:'5 小时限额',resetAt:resetIn(38)},{remainingPercent:56,label:'每周限额',resetAt:resetIn(3380)}],planType:'plus',source:'http',observedAt:now};
const tokens=require('./token-fixture.cjs')();
process.argv.push('--data',data);
const originalLoad=Module._load;
Module._load=function(name,parent,...args){
  if(name==='../runtime/quota.cjs')return {QuotaReader:class{constructor(){this.snapshot=quota;}async refresh(){return quota;}}};
  if(name==='node:worker_threads')return {Worker:class extends EventEmitter{postMessage(){queueMicrotask(()=>this.emit('message',{type:'tokens',value:tokens}));}terminate(){}}};
  return originalLoad.call(this,name,parent,...args);
};
BrowserWindow.prototype.showInactive=function(){};
app.whenReady().then(()=>{screen.getDisplayMatching=()=>({workAreaSize:{width:1280,height:800}});});
require('../desktop/main.cjs');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const state=()=>JSON.parse(fs.readFileSync(path.join(data,'window-state.json'),'utf8'));
(async()=>{
  await app.whenReady();
  let bridge;
  for(let n=0;n<250&&!bridge;n++){try{bridge=JSON.parse(fs.readFileSync(path.join(data,'bridge.json'),'utf8'));if(bridge.pid!==process.pid)bridge=null;}catch{}await delay(20);}
  if(!bridge)throw Error('No renderer bridge');
  const socket=net.connect('\\\\.\\pipe\\'+bridge.pipe);
  await new Promise((resolve,reject)=>{socket.once('connect',resolve);socket.once('error',reject);});
  const send=()=>socket.write(JSON.stringify({token:bridge.token,state:{hostAlive:true,attached:true,visible:true,dpi:96,bounds:{width:1280,height:800}}})+'\n');
  send();const heartbeat=setInterval(send,300);
  const win=BrowserWindow.getAllWindows()[0],js=code=>win.webContents.executeJavaScript(code);
  win.webContents.setAudioMuted(true);
  for(let n=0;n<200;n++){if(await js(`document.querySelector('#character-canvas')?.dataset.source?.includes('portrait-0000')&&document.documentElement.lang==='en-US'`))break;await delay(30);}
  assert.equal(await js(`document.documentElement.lang`),'en-US');
  assert.ok(await js(`document.querySelector('#character-canvas').dataset.source?.includes('portrait-0000')`));
  win.webContents.send('tokens',tokens);
  await delay(200);
  async function capture(region,name){
    await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});await delay(80);
    const shot=await win.webContents.capturePage(region,{stayHidden:true,stayAwake:true});
    fs.writeFileSync(path.join(output,name),shot.toPNG());
    return shot;
  }
  await capture(state().region[0],'companion.png');
  if(process.argv.includes('--gesture')){
    const region=state().region[0],point={x:Math.round(region.x+region.width*.55),y:Math.round(region.y+region.height*.45)};
    const input=type=>win.webContents.sendInputEvent({type,...point,button:'left',clickCount:1});
    const freeze=ms=>js(`(()=>{const a=document.getElementById('character-canvas').getAnimations()[0];
      if(!a)return false;a.pause();a.currentTime=${ms};return true;})()`);
    const frames=[];
    const step=async(ms,n)=>{
      assert.ok(await freeze(ms),'expected active feedback animation');
      const shot=await capture(region,'frame-'+String(n).padStart(2,'0')+'.png');
      const pixels=shot.toBitmap();
      for(let i=3;i<4*shot.getSize().width;i+=4)assert.ok(pixels[i]<128,'clipped top edge on frame '+n);
      const geometry=await js(`(()=>{
        const canvas=document.getElementById('character-canvas'),style=getComputedStyle(canvas);
        const draw=canvas.getBoundingClientRect(),widget=document.getElementById('widget').getBoundingClientRect();
        const matrix=new DOMMatrixReadOnly(style.transform==='none'?undefined:style.transform);
        const origin=Number.parseFloat(style.transformOrigin.split(' ')[1]);
        return {foot:draw.top+origin*matrix.d-widget.top,zoom:matrix.d};
      })()`);
      assert.ok(!frames.length||Math.abs(geometry.foot-frames[0].foot)<.5,'the press moved the foot anchor');
      frames.push(geometry);
    };
    input('mouseMove');input('mouseDown');await delay(100);
    for(let i=0;i<5;i++)await step(i*75/4,i);
    await js("document.getElementById('character-canvas').getAnimations()[0].finish()");
    input('mouseUp');await delay(12);
    for(let i=0;i<11;i++)await step(i*20,i+5);
    assert.equal(state().clicks,1);
    await js("document.getElementById('character-canvas').getAnimations()[0].finish()");
    await capture(region,'frame-16.png');
    fs.writeFileSync(path.join(output,'gesture.json'),JSON.stringify(frames));
  }
  await js(`window.widget.openSettings()`);await delay(200);
  for(const [tab,name]of [['quota','quota.png'],['token','token-30-days.png'],['appearance','appearance.png']]){
    await js(`document.querySelector('#${tab}-tab').click();document.querySelector('#panel-body').scrollTop=0;`);
    if(tab==='token'){
      await js(`document.querySelector('[data-period="days30"]').click()`);
      assert.equal(await js("document.querySelectorAll('.chart-bar').length"),30);
    }
    if(tab==='quota')assert.equal(await js("document.querySelectorAll('.reset-local').length"),2);
    await delay(180);await capture(state().region[1],name);
  }
  fs.writeFileSync(path.join(output,'result.json'),JSON.stringify({passed:true}));
  clearInterval(heartbeat);socket.destroy();app.quit();
})().catch(error=>{fs.writeFileSync(path.join(output,'error.txt'),error.stack);app.exit(1);});
