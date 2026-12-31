(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('./i18n.js'));else root.quotaView=factory(root.uiText);})(globalThis,(i18n)=>{
  function resetInfo(resetAt,now=Date.now(),language='zh-CN'){
    const t=(key,values)=>i18n.t(key,values,language);
    // A reset_after_seconds value may include the observation's milliseconds.
    // Undo floating-point noise before Date truncates a precise deadline.
    const date=Number.isFinite(resetAt)?new Date(Math.round(resetAt*1000)):null;
    if(!date||!Number.isFinite(date.getTime()))return {seconds:null,duration:t('未知'),text:t('重置时间未知'),localTime:'',localText:''};
    const ms=date.getTime()-now;
    if(ms<=0)return {seconds:0,duration:t('等待更新'),text:t('等待更新'),localTime:'',localText:''};
    const seconds=Math.ceil(ms/1000),minutes=Math.floor(ms/60000),hours=Math.floor(minutes/60);
    const units=[];
    if(hours>=24)units.push([Math.floor(hours/24),'天','d'],[hours%24,'小时','h']);
    else{
      if(hours)units.push([hours,'小时','h']);
      if(minutes%60)units.push([minutes%60,'分钟','m']);
      if(!minutes)units.push([seconds,'秒','s']);
    }
    const en=language==='en-US';
    const duration=units.map(([n,zh,english])=>n+(en?english:zh)).join(en?' ':'');
    const sentenceDuration=en?duration:units.map(([n,zh])=>n+' '+zh).join(' ');
    // Read local calendar fields at the target instant, including any DST change.
    const pad=n=>String(n).padStart(2,'0');
    const localTime=[date.getFullYear(),pad(date.getMonth()+1),pad(date.getDate())].join('-')+' '+
      [date.getHours(),date.getMinutes(),date.getSeconds()].map(pad).join(':');
    return {seconds,duration,text:t('{duration}后重置',{duration:sentenceDuration}),localTime,localText:t('本机时间 {time}',{time:localTime})};
  }
  const countdown=(resetAt,now,language)=>resetInfo(resetAt,now,language).text;
  function quotaState(quota,now=Date.now()){
    const windows=Array.isArray(quota?.windows)?quota.windows.filter(w=>w&&typeof w==='object'):[];
    const selected=windows.filter(w=>Number.isFinite(w.remainingPercent)).sort((a,b)=>a.remainingPercent-b.remainingPercent)[0]||windows[0];
    const stale=Boolean(quota?.stale)||Number.isFinite(quota?.observedAt)&&now-quota.observedAt>120000;
    return {windows,selected,stale};
  }
  const tone=p=>p===null?'unknown':p>20?'normal':p>10?'orange':'red';
  function present(quota,width,now=Date.now(),language='zh-CN'){
    const text=value=>i18n.t(value,{},language);
    const {windows,selected,stale}=quotaState(quota,now);
    const cards=windows.map(w=>{
      const reset=resetInfo(w.resetAt,now,language);
      const remainingPercent=Number.isFinite(w.remainingPercent)?w.remainingPercent:null;
      return {...w,label:text(w.label),remainingPercent,percentText:remainingPercent===null?text('未知'):Math.round(remainingPercent)+'%',
        resetText:reset.text,resetLocalTime:reset.localTime,resetLocalText:reset.localText,expired:reset.seconds===0,tone:tone(remainingPercent)};
    });
    const current=cards[windows.indexOf(selected)],unavailable=text('暂无可用额度数据');
    const freshness=current?.expired?text('等待更新'):stale?text('旧数据'):'';
    const statusText=current?.expired?text('等待更新'):stale?text('数据待更新'):Number.isFinite(current?.remainingPercent)?text('实时额度'):unavailable;
    return {empty:cards.length?'':unavailable,showCompactBar:width>=120&&Number.isFinite(current?.remainingPercent),
      statusText:cards.some(card=>card.expired)?text('等待更新'):stale?text('数据待更新'):'',
      compact:{label:current?.label||unavailable,text:current?.percentText||unavailable,remainingPercent:current?.remainingPercent??null,
        tone:current?.tone||'unknown',stale:Boolean(freshness),freshness,statusText},cards};
  }
  function presentTokens(tokens,language='zh-CN'){
    const names={hours24:'最近 24 小时',days7:'最近 7 天',days30:'最近 30 天'},max=tokens?.values?.days30;
    const rows=Object.entries(names).map(([key,label])=>{
      const value=tokens?.values?.[key],known=Number.isSafeInteger(value)&&value>=0;
      const divisor=known?(value>=999950000?1e9:value>=999950?1e6:value>=1000?1e3:1):1;
      return {label:i18n.t(label,{},language),text:known?new Intl.NumberFormat('en-US').format(value):'—',number:known?(divisor===1?String(value):(value/divisor).toFixed(1)):'—',unit:{1000:'K',1000000:'M',1000000000:'B'}[divisor]||'',percent:known&&max>0?Math.min(100,value/max*100):0,known};
    });
    const label={indexing:'索引中',partial:'部分覆盖',complete:'完成'}[tokens?.coverage] || '索引中';
    return {rows,coverageText:i18n.t('{state} · {indexed}/{total} 个文件',{state:i18n.t(label,{},language),indexed:tokens?.filesIndexed||0,total:tokens?.filesDiscovered||0},language)};
  }
  return {present,countdown,resetInfo,quotaState,presentTokens};
});
