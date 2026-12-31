(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('./view-model.js'));else root.dialogueModel=factory(root.quotaView);})(globalThis,(quotaView)=>{
  function presets(language='zh-CN'){
    const en=language==='en-US';
    return [
      [
        ['gentle','温柔提醒','{称呼}，再过{重置时间}，额度就重置啦。','{称呼}, your quota resets in {重置时间}.'],
        ['brief','简洁播报','{称呼}，重置倒计时：{重置时间}。','{称呼}, reset countdown: {重置时间}.'],
        ['patient','耐心等待','{称呼}，还有{重置时间}就重置啦，我们慢慢来。','{称呼}, the next reset is in {重置时间}. Take your time.']
      ],
      [
        ['encourage','积极鼓励','{称呼}，每一步都算数，继续按自己的节奏前进吧！','{称呼}, every step counts. Keep going at your own pace!'],
        ['focus','专注向前','{称呼}，把眼前这一步做好，离目标就更近啦！','{称呼}, focus on this step. You are getting closer!'],
        ['rest','休息关怀','{称呼}，辛苦啦！休息一下，回来继续加油。','{称呼}, well done! Take a break, then come back refreshed.'],
        ['company','温柔陪伴','{称呼}，不用着急，我会陪你一点点完成。','{称呼}, there is no rush. We can take it one step at a time.']
      ]
    ].map(rows=>rows.map(([id,label,zh,english])=>({id,label,template:en?english:zh})));
  }
  const defaults=()=>({address:'主人',lines:presets().map(rows=>rows[0].template)});
  const displayAddress=(address,language)=>language==='en-US'&&address==='主人'?'Master':address;
  const expandAddress=(line,address)=>line.replace(/\{称呼\}/g,()=>address);
  function editablePreset(template,address,language){
    const line=language==='en-US'?template.replace(/\{重置时间\}/g,'{resetTime}'):template;
    return expandAddress(line,displayAddress(address,language));
  }
  // Older editors saved the expanded salutation. Match the entire line, never
  // fragments of user text, and keep the original preferences language-neutral.
  function localizedPreset(line,index,address,language){
    for(const source of ['zh-CN','en-US']){
      const match=presets(source)[index].find(({template})=>
        line===template||line===expandAddress(template,address)||line===editablePreset(template,address,source));
      if(match)return presets(language)[index].find(p=>p.id===match.id);
    }
  }
  function editableLine(line,index,address,language){
    const preset=localizedPreset(line,index,address,language);
    return preset?editablePreset(preset.template,address,language):expandAddress(line,address);
  }
  function validate(v){
    if(!v||Object.keys(v).some(k=>!['address','lines'].includes(k))||typeof v.address!=='string'||!v.address.trim()||v.address.length>32||!Array.isArray(v.lines)||v.lines.length!==2||[0,1].some(i=>typeof v.lines[i]!=='string'||!v.lines[i].trim()||v.lines[i].length>240))throw Error('请填写两段对话，每段最多 240 字。');
    return {address:v.address.trim(),lines:v.lines.map(s=>s.trim())};
  }
  function upgrade(value){
    const v=validate(value),old=['{称呼}，{重置时间}。','{称呼}，额度消耗好快呀，记得歇一歇。'],next=defaults();
    return {...v,lines:v.lines.map((line,i)=>line===old[i]?next.lines[i]:line)};
  }
  function present(v,index,quota,now=Date.now(),language='zh-CN'){
    const en=language==='en-US',unknown=en?'Unknown':'未知';
    const {selected,stale}=quotaView.quotaState(quota,now);
    const {seconds,text:reset,duration:resetDuration}=quotaView.resetInfo(selected?.resetAt,now,language);
    const remaining=Number.isFinite(selected?.remainingPercent)?Math.round(selected.remainingPercent)+'%':unknown;
    const count=Number.isSafeInteger(quota?.resetCredits?.availableCount)&&quota.resetCredits.availableCount>=0?String(quota.resetCredits.availableCount):unknown;
    const i=index===1?1:0,preset=localizedPreset(v.lines[i],i,v.address,language);
    let template=preset?.template||v.lines[i];
    const hasReset=/\{(重置时间|resetTime)\}/.test(template);
    if(preset&&i===0&&seconds===null)template=en?'{称呼}, the reset time is unavailable.':'{称呼}，暂时还没查到重置时间。';
    if(preset&&i===0&&seconds===0)template=en?'{称呼}, waiting for a quota update.':'{称呼}，额度正在等待更新。';
    const values={'称呼':preset?displayAddress(v.address,language):v.address,'剩余额度':remaining,'重置时间':resetDuration,resetTime:resetDuration,'重置卡次数':count};
    const line=template.replace(/\{(称呼|剩余额度|重置时间|resetTime|重置卡次数)\}/g,(_,key)=>values[key]);
    const warning=stale&&seconds!==0?(en?'Data needs updating':'数据待更新'):'';
    const resetHint=[hasReset?'':reset,warning].filter(Boolean).join(' · ');
    return {line,reset,resetDuration,hasReset,resetHint,remaining,count,stale:Boolean(quota?.resetCredits?.stale)};
  }
  return {defaults,validate,upgrade,presets,editableLine,editablePreset,present};
});
