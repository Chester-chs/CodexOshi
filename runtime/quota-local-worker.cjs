// Only file metadata and sanitized quota windows survive a refresh. This
// separate Worker never receives the authentication file or an access token.
const {parentPort,workerData}=require('node:worker_threads');
const {readLocal}=require('./quota.cjs');
const cache=new Map();
let paused=null,resume,busy=false;
parentPort.on('message',async message=>{
  if(message?.type==='pause'){
    if(!paused)paused=new Promise(resolve=>{resume=resolve;});
    return;
  }
  if(message?.type==='resume'){resume?.();paused=null;resume=null;return;}
  if(message?.type!=='read'||busy)return;
  busy=true;
  const scan={wait:()=>paused};
  try{
    const quota=await readLocal(workerData.codexHome,cache,scan);
    parentPort.postMessage({quota,bytesRead:scan.bytesRead});
  }catch{parentPort.postMessage({quota:null});}
  finally{busy=false;}
});
