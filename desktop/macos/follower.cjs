const {spawn}=require('node:child_process');
const path=require('node:path');
function parseState(line){
  try{
    const state=JSON.parse(line);
    if(state.mode==='permission')return state;
    if(state.mode==='hidden')return {hostAlive:true,visible:false,attached:false};
    const b=state.bounds;
    if(state.mode!=='attached'||!b||!['x','y','width','height'].every(k=>Number.isFinite(b[k]))||b.width<1||b.height<1)return null;
    return {hostAlive:true,visible:true,attached:true,dpi:96,bounds:b};
  }catch{return null;}
}
function follow({screen,onState,startObserver=()=>spawn(path.join(__dirname,'window-observer'),[],{stdio:['ignore','pipe','ignore']})}){
  let child,closed=false,watchdog,retry,last;
  const hidden={hostAlive:true,visible:false,attached:false};
  function publish(state){
    if(closed)return;
    // Keep a stable identity on heartbeats, but allow recovery of a window
    // hidden externally by macOS even if the host bounds have not changed.
    if(!last||last.visible!==state.visible||
      ['x','y','width','height'].some(k=>last.bounds?.[k]!==state.bounds?.[k]))last=state;
    onState(last);
  }
  function start(){
    if(closed)return;
    let pending='';
    const current=child=startObserver();
    function lost(){
      if(closed||child!==current)return;
      child=null;clearTimeout(watchdog);
      current.kill();publish(hidden);
      retry=setTimeout(start,2000);
    }
    // Wait for real bounds before clamping any saved secondary-screen position.
    watchdog=setTimeout(lost,5000);
    current.on('error',lost);current.on('exit',lost);
    current.stdout.setEncoding('utf8');
    current.stdout.on('data',chunk=>{
      if(closed||child!==current)return;
      pending+=chunk;if(pending.length>65536){pending='';return;}
      let end;while((end=pending.indexOf('\n'))>=0){
        const state=parseState(pending.slice(0,end));pending=pending.slice(end+1);
        if(!state)continue;
        watchdog.refresh();
        if(state.mode==='permission')publish({hostAlive:true,visible:true,attached:true,dpi:96,bounds:screen.getPrimaryDisplay().workArea});
        else publish(state);
      }
    });
  }
  start();
  return {close(){closed=true;clearTimeout(watchdog);clearTimeout(retry);child?.kill();}};
}
module.exports={follow,parseState};
