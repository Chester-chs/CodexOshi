const {test}=require('node:test');const assert=require('node:assert/strict');
const {present,countdown}=require('../desktop/ui/view-model.js');
const {presentTokens}=require('../desktop/ui/view-model.js');
test('0/1/2 actual windows render and compact chooses the limiting window',()=>{
  assert.equal(present({windows:[]},160,0).empty,'暂无可用额度数据');
  const q={windows:[{id:'primary',label:'每周限额',remainingPercent:65,resetAt:90000}]};
  assert.equal(present(q,160,0).compact.label,'每周限额');assert.equal(present(q,160,0).cards.length,1);
  q.windows.push({id:'secondary',label:'5 小时限额',remainingPercent:18,resetAt:18000});
  const v=present(q,160,0);assert.equal(v.cards.length,2);assert.equal(v.compact.remainingPercent,18);
});
test('remaining thresholds and narrow-width downgrade use real remaining values',()=>{
  for(const [percent,tone] of [[21,'normal'],[20,'orange'],[11,'orange'],[10,'red'],[6,'red'],[5,'red'],[0,'red']]) {
    const v=present({windows:[{remainingPercent:percent}]},119,0);assert.equal(v.compact.tone,tone);assert.equal(v.showCompactBar,false);
  }
  assert.equal(present({windows:[{remainingPercent:65}]},120,0).showCompactBar,true);
});
test('countdown decreases and an expired deadline never restores quota',()=>{
  assert.equal(countdown(90000,0),'1 天 1 小时后重置');assert.equal(countdown(90000,3600000),'1 天 0 小时后重置');
  const v=present({windows:[{remainingPercent:3,resetAt:1}]},160,2000);
  assert.equal(v.cards[0].resetText,'等待更新');assert.equal(v.cards[0].remainingPercent,3);
});
test('cards, embedded dialogue durations and standalone reset hints use one deadline',()=>{
  const model=require('../desktop/ui/dialogue-model.js');
  for(const [seconds,zh,en] of [
    [90000,'1天1小时','1d 1h'],[3661,'1小时1分钟','1h 1m'],[3600,'1小时','1h'],
    [1200,'20分钟','20m'],[60,'1分钟','1m'],[59,'59秒','59s'],[23,'23秒','23s'],[0.001,'1秒','1s']
  ])for(const [language,expected] of [['zh-CN',zh],['en-US',en]]){
    const q={windows:[{remainingPercent:90,resetAt:450000},{remainingPercent:16,resetAt:seconds}]};
    const view=present(q,260,0,language),card=view.cards[1];
    const embedded=model.present(model.defaults(),0,q,0,language);
    const separate=model.present({address:'A',lines:['Hi','Bye']},0,q,0,language);
    assert.equal(embedded.resetDuration,expected);assert.ok(embedded.line.includes(expected));assert.equal(embedded.resetHint,'');
    assert.equal(card.resetText,embedded.reset);assert.equal(card.resetText,separate.resetHint);
    assert.ok(card.resetText.replaceAll(' ','').includes(expected.replaceAll(' ','')));
    assert.equal(view.compact.stale,false);assert.equal(card.expired,false);
  }
});
test('deadline arrival takes precedence over stale reads and never substitutes a fresh percentage',()=>{
  const q={windows:[{remainingPercent:3,resetAt:100},{remainingPercent:30,resetAt:200}],observedAt:99999};
  for(const stale of [false,true])for(const now of [100000,100001]){
    const v=present({...q,stale},260,now,'en-US');
    assert.equal(v.compact.text,'3%');assert.equal(v.compact.stale,true);
    assert.equal(v.compact.freshness,'Waiting for update');assert.equal(v.compact.statusText,'Waiting for update');
    assert.equal(v.statusText,'Waiting for update');assert.equal(v.cards[0].resetLocalText,'');assert.equal(v.cards[0].expired,true);
    assert.equal(v.cards[1].expired,false);assert.equal(v.cards[1].resetText,'Resets in 1m');
  }
  assert.equal(present(q,260,99999).compact.statusText,'实时额度');
  assert.equal(present({windows:[]},260,99999).compact.statusText,'暂无可用额度数据');
  for(const resetAt of [null,undefined,NaN,Infinity,1e30]){
    const card=present({windows:[{resetAt}]},260,99999).cards[0];
    assert.equal(card.resetText,'重置时间未知');assert.equal(card.resetLocalTime,'');assert.equal(card.percentText,'未知');
  }
});
test('local clock uses the date at the reset instant, including year rollover',()=>{
  const reset=new Date(2027,0,1,0,2,3);
  const quota={windows:[{remainingPercent:55,resetAt:reset.getTime()/1000}]};
  for(const language of ['zh-CN','en-US']){
    const v=present(quota,260,reset.getTime()-1200000,language);
    assert.equal(v.cards[0].resetLocalTime,'2027-01-01 00:02:03');
    assert.equal(v.cards[0].resetLocalText,(language==='en-US'?'Local time ':'本机时间 ')+'2027-01-01 00:02:03');
  }
});
test('relative deadlines retain milliseconds and count real time across a daylight saving jump',()=>{
  assert.equal(countdown(100082/1000+1200,100082,'en-US'),'Resets in 20m');
  const before=process.env.TZ;
  try{
    process.env.TZ='America/New_York';
    const now=Date.parse('2026-03-08T06:50:00Z');
    const q={windows:[{remainingPercent:11,resetAt:now/1000+1200}]};
    const card=present(q,260,now,'en-US').cards[0];
    assert.equal(card.resetLocalTime,'2026-03-08 03:10:00');
    assert.equal(card.resetText,'Resets in 20m');
  }finally{if(before===undefined)delete process.env.TZ;else process.env.TZ=before;}
});
test('token rows have thousand separators, normalized comparison bars, and coverage text',()=>{
  const view=presentTokens({values:{hours24:1200,days7:3000,days30:6000},coverage:'indexing',filesIndexed:2,filesDiscovered:4});
  assert.deepEqual(view.rows.map(r=>[r.text,r.percent]),[['1,200',20],['3,000',50],['6,000',100]]);assert.match(view.coverageText,/索引中/);
  assert.match(presentTokens({values:null,coverage:'partial'}).coverageText,/部分覆盖/);
  assert.equal(presentTokens({values:null,coverage:'partial'}).rows[0].text,'—');
});
