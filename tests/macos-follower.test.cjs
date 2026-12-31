const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {follow,parseState}=require('../desktop/macos/follower.cjs');
test('macOS positions retain negative monitor coordinates and point units',()=>{
  assert.deepEqual(parseState(JSON.stringify({mode:'attached',bounds:{x:-1440,y:40,width:1200,height:800}})),{hostAlive:true,visible:true,attached:true,dpi:96,bounds:{x:-1440,y:40,width:1200,height:800}});
});
test('missing permission differs from hidden host',()=>{
  assert.equal(parseState('{"mode":"permission"}').mode,'permission');
  assert.equal(parseState('{"mode":"hidden"}').visible,false);
});
test('reject malformed window geometry',()=>{
  for(const line of ['bad','{}','{"mode":"attached","bounds":{"x":0,"y":0,"width":-1,"height":80}}'])assert.equal(parseState(line),null);
});
function fixture(t){
  const states=[],children=[];
  const screen={getPrimaryDisplay:()=>({workArea:{x:0,y:22,width:1280,height:778}})};
  const follower=follow({screen,onState:state=>states.push(state),startObserver(){
    const child=new EventEmitter();
    child.stdout=Object.assign(new EventEmitter(),{setEncoding(){}});
    child.send=chunk=>child.stdout.emit('data',chunk);
    child.kill=()=>{child.killed=true;};
    children.push(child);return child;
  }});
  t.after(()=>follower.close());
  return {children,follower,states};
}
const secondary=JSON.stringify({mode:'attached',bounds:{x:-2400,y:0,width:2400,height:1440}})+'\n';
test('first complete Mac observation uses secondary display without a primary-screen jump',t=>{
  const {children:[child],states}=fixture(t);
  child.send('bad\n'+secondary.slice(0,24));
  assert.deepEqual(states,[]);
  child.send(secondary.slice(24)+secondary);
  assert.equal(states[0].bounds.width,2400);
  assert.equal(states[0].bounds.x,-2400);
  assert.equal(states[0],states[1],'identical heartbeats must not trigger another layout');
  child.send('{"mode":"hidden"}\n{"mode":"permission"}\n');
  assert.equal(states[2].visible,false);
  assert.equal(states[3].bounds.width,1280);
  child.send(secondary);
  assert.equal(states[4].bounds.width,2400);
});
test('observer failure hides the overlay and ignores stale output until a fresh sample',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {children,follower,states}=fixture(t);
  children[0].send(secondary);
  children[0].emit('error',Error('lost'));
  children[0].emit('exit',1);children[0].send(secondary);
  assert.equal(states.at(-1).visible,false);
  t.mock.timers.tick(2000);assert.equal(children.length,2);
  children[1].send(secondary);
  assert.equal(states.at(-1).visible,true);
  t.mock.timers.tick(5001);
  assert.equal(states.at(-1).visible,false);
  assert.equal(children[1].killed,true);
  follower.close();t.mock.timers.tick(5000);assert.equal(children.length,2);
});
