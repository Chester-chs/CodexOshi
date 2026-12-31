const path=require('node:path');
const USAGE_URL='https://chatgpt.com/backend-api/wham/usage';
function isSessionName(name){
  return typeof name==='string'&&!/[:\\/\0]/.test(name)&&(name.endsWith('.jsonl')||name.endsWith('.jsonl.zst'));
}
function authorizeRead(operation){
  if(operation?.method==='GET'&&operation.url===USAGE_URL&&Object.keys(operation).length===2)return;
  if(['initialize','account/rateLimits/read'].includes(operation?.rpc)&&Object.keys(operation).length===1)return;
  if(typeof operation?.file==='string'&&typeof operation.codexHome==='string'&&Object.keys(operation).length===2){
    const relative=path.relative(path.resolve(operation.codexHome),path.resolve(operation.file));
    if(relative==='auth.json'||(relative.startsWith('sessions'+path.sep)&&!relative.includes(':')&&isSessionName(path.basename(relative))))return;
  }
  throw Error('Read outside quota allowlist');
}
module.exports={USAGE_URL,authorizeRead,isSessionName};
