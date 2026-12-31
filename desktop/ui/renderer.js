const button=document.getElementById('widget'),resident=document.getElementById('resident-content'),details=document.getElementById('details'),panelBody=document.getElementById('panel-body'),text=(value,args)=>window.uiText.t(value,args);
let widgetPosition={x:8,y:8},start=null,moved=false,quota={windows:[]},width=160,tokens=null;
let wheelEvents=0,scrollReportPending=false,layoutDragging=false,residentDocked=false;
let feedbackAnimation,speechIndex=0,dialoguePreferences=window.dialogueModel.defaults(),inactive=false;
const clickSound=window.codiSound.createPlayer();
window.clickSoundPlayer=clickSound;
window.addEventListener('pagehide',()=>clickSound.dispose());
let tokenPeriod='hours24';
const speech=document.getElementById("speech");
function nextSpeech(){if(!speech.hidden)window.widget.gesture({type:'speech-next'});}
speech.addEventListener('click',nextSpeech);
speech.addEventListener('keydown',event=>{if((event.key==='Enter'||event.key===' ')&&!event.repeat){event.preventDefault();nextSpeech();}});
const codiSwitch=document.getElementById('codi-power'),codiLauncher=document.getElementById('codi-launcher'),keyboardButton=document.getElementById('keyboard-mode');
window.codiEnabled=true;
async function switchCodi(enabled){
  codiSwitch.disabled=codiLauncher.disabled=true;
  try{const result=await window.widget.setEnabled(enabled);if(!result.ok)throw Error(result.error||text('卡片设置未能保存，请检查本机文件权限。'));}
  catch(error){document.getElementById('panel-error').textContent=error.message;codiLauncher.title=error.message;}
  finally{codiSwitch.disabled=codiLauncher.disabled=false;}
}
codiSwitch.addEventListener('click',()=>switchCodi(false));codiLauncher.addEventListener('click',()=>switchCodi(true));
// Only animate the painted canvas. Layout, left-facing mirror and controls stay put.
const portraitCanvas=document.getElementById('character-canvas');
function cancelFeedback(){
  feedbackAnimation?.cancel();feedbackAnimation=null;
}
function pressPortrait(){
  const prior=feedbackAnimation?getComputedStyle(portraitCanvas).transform:'none';
  cancelFeedback();
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const frames=reduced?[{opacity:1},{opacity:.78}]:
    [{transform:prior},{transform:'scale('+ (portraitCanvas.dataset.pressWidth||1.05) +', .88)'}];
  feedbackAnimation=portraitCanvas.animate(frames,{duration:75,fill:'forwards',easing:'cubic-bezier(.2,.8,.3,1)'});
}
function releasePortrait(){
  const press=feedbackAnimation;if(!press)return;
  // Complete a fast tap and the spring on one timeline. A delayed animation
  // event (for example after a window switch) must never leave the pet pressed.
  const left=Math.max(0,75-(press.currentTime||0)),duration=220+left;
  const pressed=press.effect.getKeyframes().at(-1),reduced=pressed.opacity!==undefined;
  const state=getComputedStyle(portraitCanvas);
  const frames=left?[{...(reduced?{opacity:state.opacity}:{transform:state.transform}),
    offset:0,easing:'cubic-bezier(.2,.8,.3,1)'}]:[];
  if(reduced)frames.push({opacity:.78,offset:left/duration,easing:'ease-out'},{opacity:1});
  else{
    const height=portraitCanvas.dataset.reboundHeight||1;
    frames.push({transform:pressed.transform,offset:left/duration,easing:'cubic-bezier(.25,.65,.35,1)'},
      {transform:'scale(.995, '+height+')',offset:(left+134)/duration,easing:'ease-in-out'},
      {transform:'scale(1, 1)'});
  }
  press.cancel();
  const release=portraitCanvas.animate(frames,{duration});
  feedbackAnimation=release;
  release.onfinish=()=>{if(feedbackAnimation===release)feedbackAnimation=null;};
}
function reportScroll(){
  if(scrollReportPending)return;scrollReportPending=true;
  requestAnimationFrame(()=>{
    scrollReportPending=false;const r=document.querySelector('#character-tab').getBoundingClientRect();
    window.widget.panelScroll?.({top:Math.max(0,Math.round(panelBody.scrollTop)),height:panelBody.scrollHeight,clientHeight:panelBody.clientHeight,wheelEvents,tab:document.querySelector('nav [aria-selected="true"]').id.replace('-tab',''),roleTab:{x:Math.max(0,Math.round(r.x+r.width/2)),y:Math.max(0,Math.round(r.y+r.height/2))}});
  });
}
panelBody.addEventListener('wheel',()=>{wheelEvents=Math.min(100000,wheelEvents+1);reportScroll();},{passive:true});
panelBody.addEventListener('scroll',reportScroll,{passive:true});
function rectangle(element,r){for(const key of ['left','top','width','height'])element.style[key]=(r[key==='left'?'x':key==='top'?'y':key])+'px';}
window.widget.layout(value=>{
  window.codiEnabled=value.widgetEnabled!==false;button.hidden=!window.codiEnabled;codiLauncher.hidden=window.codiEnabled;
  clickSound.setEnabled(window.codiEnabled&&value.panelPreferences?.clickSoundEnabled!==false);
  codiSwitch.setAttribute('aria-checked',String(window.codiEnabled));codiLauncher.setAttribute('aria-checked',String(window.codiEnabled));
  if(!window.codiEnabled){cancelPress();details.hidden=true;speech.hidden=true;keyboardButton.setAttribute('aria-pressed','false');rectangle(codiLauncher,value.regions[0]);return;}
  widgetPosition=value.widget;width=value.regions[0].width;rectangle(button,value.regions[0]);
  const stage=document.getElementById('character-stage'),compactOnly=value.temporaryBar||value.panelPreferences?.compactOnly===true;
  button.toggleAttribute('data-mini',Boolean(value.temporaryBar));
  // The hidden canvas cannot recompute the previous portrait's inline bounds.
  if(compactOnly&&!stage.hidden)Object.assign(resident.querySelector('.compact-line').style,{left:'',right:'',width:''});
  stage.hidden=compactOnly;
  const base=value.temporaryBar?value.regions[0]:value.residentSize||value.regions[0],scale=Math.min(value.regions[0].width/base.width,value.regions[0].height/base.height);
  width=base.width;
  resident.style.width=base.width+'px';resident.style.height=base.height+'px';resident.style.transform=`scale(${scale})`;residentDocked=Boolean(value.docked);button.style.cursor=residentDocked?'pointer':'grab';
  const alignRight=!Boolean(value.mirrored);
  resident.style.left=(alignRight?value.regions[0].width-base.width*scale:0)+'px';
  layoutDragging=Boolean(value.dragging);
  stage.style.transform=value.mirrored?'scaleX(-1)':'none';
  if(!compactOnly)window.resizeCharacter?.(base.width,base.height,alignRight,Boolean(value.mirrored));
  const opening=value.expanded&&details.hidden;
  if(opening)selectTab('quota');
  details.hidden=!value.expanded;
  window.updatePortraitActivity?.();
  if(value.expanded)rectangle(details,value.regions[1]);
  keyboardButton.setAttribute('aria-pressed',String(Boolean(value.expanded&&value.keyboardMode)));
  if(opening&&value.keyboardMode)document.querySelector('nav [aria-selected="true"]').focus();
  speech.hidden=!value.speechVisible;if(value.speechVisible){rectangle(speech,value.regions[1]);speechIndex=value.speechIndex;dialoguePreferences=value.dialoguePreferences||dialoguePreferences;}
  if(!layoutDragging&&!value.resizing){render();reportScroll();}
});
window.widget.quota(value=>{quota=value;render();});
window.widget.tokens(value=>{tokens=value;renderTokens();});
function selectTab(name){
  if(!['quota','token','character','appearance'].includes(name))return;
  for(const tab of ['quota','token','character','appearance']){
    document.getElementById(tab+'-panel').hidden=tab!==name;
    const button=document.getElementById(tab+'-tab');button.setAttribute('aria-selected',String(tab===name));button.tabIndex=tab===name?0:-1;
  }
  panelBody.scrollTop=0;reportScroll();window.updatePortraitActivity?.();if(name==='token')window.widget.readTokens();
}
for(const name of ['quota','token','character','appearance'])document.getElementById(name+'-tab').addEventListener('click',()=>selectTab(name));
document.querySelector('nav[role="tablist"]').addEventListener('keydown',event=>{
  const names=['quota','token','character','appearance'],current=names.indexOf(document.activeElement.id.replace('-tab',''));
  if(current<0)return;
  const next={ArrowRight:(current+1)%names.length,ArrowLeft:(current+names.length-1)%names.length,Home:0,End:names.length-1}[event.key];
  if(next===undefined)return;event.preventDefault();selectTab(names[next]);document.getElementById(names[next]+'-tab').focus();
});
keyboardButton.addEventListener('click',async()=>{
  if(keyboardButton.disabled)return;keyboardButton.disabled=true;
  const enabled=keyboardButton.getAttribute('aria-pressed')!=='true';
  try{const result=await window.widget.panelKeyboardMode(enabled);if(!result?.ok)return;keyboardButton.setAttribute('aria-pressed',String(enabled));if(enabled)document.querySelector('nav [aria-selected="true"]').focus();}
  catch(error){document.getElementById('panel-error').textContent=error?.message||text('键盘操作不可用');}
  finally{keyboardButton.disabled=false;}
});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!details.hidden&&keyboardButton.getAttribute('aria-pressed')==='true'){event.preventDefault();window.widget.collapse();}});
document.getElementById('close').addEventListener('click',()=>window.widget.collapse());
const gear=document.getElementById('settings-open');
gear.addEventListener('pointerdown',event=>event.stopPropagation());
const pinControl=document.getElementById('pin-control');
for(const type of ['pointerdown','pointerup','click'])pinControl.addEventListener(type,event=>event.stopPropagation());
gear.addEventListener('click',event=>{event.stopPropagation();window.widget.openSettings();});
function renderSpeech(now){
  if(speech.hidden)return;
  const dialogueOnly=speechIndex===1;
  speech.classList.toggle('dialogue-only',dialogueOnly);
  document.querySelector('.speech-data').hidden=dialogueOnly;
  const view=window.dialogueModel.present(dialoguePreferences,speechIndex,quota,now,window.uiText.language);
  document.getElementById('speech-text').textContent=view.line;
  document.getElementById('speech-reset').textContent=view.resetHint;
  document.getElementById('speech-reset').hidden=!view.resetHint;
  document.getElementById('speech-credits').textContent=text('重置卡：{count} 次',{count:view.count})+(view.stale?' · '+text('数据待更新'):'');
}
document.getElementById('position-reset').addEventListener('click',()=>window.widget.resetPosition());
function bar(track,fill,remaining,tone){track.className='track '+tone;fill.style.width=(remaining??0)+'%';}
function render(){
  if(inactive||layoutDragging||!window.codiEnabled)return;
  const now=Date.now();renderSpeech(now);
  const view=window.quotaView.present(quota,width,now,window.uiText.language);
  if(!document.getElementById('character-stage').hidden)window.renderCharacter?.(quota);
  document.getElementById('window-label').textContent=view.compact.label;
  button.setAttribute('aria-label',text('{label}，剩余 {value}，点击对话，拖动移动',{label:view.compact.label,value:view.compact.text})+(view.compact.stale?' · '+view.compact.statusText:''));
  const status=document.getElementById('status');
  status.textContent=view.compact.text;
  status.classList.toggle('is-percent',Number.isFinite(view.compact.remainingPercent));
  const freshness=document.getElementById('freshness');freshness.hidden=!view.compact.stale;freshness.textContent=view.compact.freshness;freshness.title=view.compact.statusText;freshness.setAttribute('aria-label',view.compact.statusText);
  document.getElementById('compact-track').hidden=!view.showCompactBar;
  bar(document.getElementById('compact-track'),document.getElementById('compact-fill'),view.compact.remainingPercent,view.compact.tone);
  button.title=view.compact.label+' · '+view.compact.statusText;
  const cards=document.getElementById('cards');cards.replaceChildren();
  if(view.empty){const empty=document.createElement('p');empty.textContent=view.empty;cards.append(empty);}
  for(const card of view.cards){
    const article=document.createElement('article'),title=document.createElement('strong'),row=document.createElement('div'),reset=document.createElement('span'),remaining=document.createElement('strong'),track=document.createElement('div'),fill=document.createElement('div');
    title.textContent=card.label;row.className='card-row';reset.textContent=card.resetText;
    if(card.resetLocalText){
      const local=document.createElement('small');local.textContent=card.resetLocalText;local.className='reset-local';
      reset.append(local);
    }
    remaining.className='quota-remaining';
    const parts=text('剩余 {value}',{value:'\uFFFC'}).split('\uFFFC'),number=document.createElement('span');
    number.className='quota-percent';number.textContent=card.percentText;remaining.append(parts[0],number,parts[1]||'');
    row.append(reset,remaining);fill.className='fill';track.append(fill);bar(track,fill,card.remainingPercent,card.tone);article.append(title,row,track);cards.append(article);
  }
  const age=Number.isFinite(quota.observedAt)?Math.max(0,Math.floor((now-quota.observedAt)/1000)):null;
  const ageText=age===null?text('尚未更新'):age<60?text('{value} 秒前更新',{value:age}):text('{value} 分钟前更新',{value:Math.floor(age/60)});
  const source={http:'接口',local:'本地额度快照',rpc:'额度 RPC',none:'暂无来源'}[quota.source] || '暂无来源';
  document.getElementById('metadata').textContent=text('套餐：{plan} · {source}',{plan:quota.planType||text('未知'),source:text(source)})+'\n'+ageText+(view.statusText?' · '+view.statusText:'');
}
function renderTokens(){
  const coverage=window.quotaView.presentTokens(tokens,window.uiText.language),view=window.tokenChart.presentSeries(tokens,tokenPeriod,window.uiText.language),chart=document.getElementById('token-chart'),exact=document.getElementById('token-exact-values');chart.replaceChildren();exact.replaceChildren();
  const label=text({hours24:'最近 24 小时',days7:'最近 7 天',days30:'最近 30 天'}[tokenPeriod]);
  document.getElementById('token-range-label').textContent=label;
  document.getElementById('token-total').textContent=view.known?view.number:'—';document.getElementById('token-total').title=view.known?view.total+' tokens':'';
  document.getElementById('token-hover').textContent='';document.getElementById('token-coverage').textContent=coverage.coverageText;
  const indexing=document.getElementById('token-status');indexing.textContent=coverage.coverageText.split(' · ')[0];indexing.hidden=tokens?.coverage==='complete';
  chart.setAttribute('aria-label',label+' · '+(view.known?view.total+' tokens':text('历史正在补齐，当前为部分覆盖')));
  if(view.known){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox','0 0 600 250');svg.setAttribute('preserveAspectRatio','none');svg.setAttribute('aria-hidden','true');
    const element=(name,attrs,content)=>{const e=document.createElementNS(svg.namespaceURI,name);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));if(content!==undefined)e.textContent=content;svg.append(e);return e;};
    for(const tick of view.ticks){const y=210-tick.percent*1.75;element('line',{x1:42,x2:592,y1:y,y2:y,class:'chart-grid'});element('text',{x:34,y:y+4,'text-anchor':'end',class:'chart-axis'},tick.label);}
    const step=548/view.bins.length,stride=Math.ceil(view.bins.length/6);
    view.bins.forEach((bin,i)=>{
      const x=44+i*step,h=bin.percent*1.75;
      const rect=element('rect',{x:x+step*.16,y:210-h,width:step*.68,height:h,rx:3,class:'chart-bar'});const title=document.createElementNS(svg.namespaceURI,'title');title.textContent=bin.tooltip;rect.append(title);
      // Full-height hit targets also expose empty periods to the pointer.
      const hit=element('rect',{x,y:30,width:step,height:185,fill:'transparent',class:'chart-hit'});hit.addEventListener('pointerenter',()=>document.getElementById('token-hover').textContent=bin.tooltip);hit.addEventListener('pointerleave',()=>document.getElementById('token-hover').textContent='');
      if(i%stride===0||i===view.bins.length-1)element('text',{x:x+step/2,y:236,'text-anchor':'middle',class:'chart-axis'},bin.label);
      const term=document.createElement('dt'),count=document.createElement('dd');term.textContent=bin.label;count.textContent=new Intl.NumberFormat(window.uiText.language).format(bin.value);exact.append(term,count);
    });chart.append(svg);
  }else{const note=document.createElement('p');note.textContent=text('历史正在补齐，当前为部分覆盖');chart.append(note);}
  document.getElementById('token-updated').textContent=Number.isFinite(tokens?.observedAt)?text('截至 {time} · 5 分钟缓存',{time:new Date(tokens.observedAt).toLocaleTimeString(window.uiText.language,{hour12:false})}):text('历史正在补齐，当前为部分覆盖');
}
for(const period of document.querySelectorAll('[data-period]'))period.addEventListener('click',()=>{tokenPeriod=period.dataset.period;for(const p of document.querySelectorAll('[data-period]'))p.setAttribute('aria-pressed',String(p===period));renderTokens();});
button.addEventListener('pointerdown',event=>{
  if(event.button!==0||start||inactive||!window.codiEnabled)return;
  event.preventDefault();button.setPointerCapture(event.pointerId);
  start={id:event.pointerId,x:event.clientX,y:event.clientY,left:widgetPosition.x,top:widgetPosition.y,portrait:Boolean(event.target.closest('#character-stage'))};moved=false;
  if(start.portrait)pressPortrait();
  window.widget.gesture({type:'hold'});
});
function movePress(event){
  if(!start||event.pointerId!==start.id)return;
  const dx=event.clientX-start.x,dy=event.clientY-start.y;
  if(Math.abs(dx)+Math.abs(dy)>3)moved=true;
  if(moved&&!residentDocked&&(start.dx!==dx||start.dy!==dy)){
    start.dx=dx;start.dy=dy;
    window.widget.gesture({type:'drag',x:start.left+dx,y:start.top+dy});
  }
}
button.addEventListener('pointermove',movePress);
function end(event){
  if(!start||event.pointerId!==start.id)return;
  // Chromium can coalesce the last move into pointerup on a fast drag.
  // Never use coordinates from cancellation or lost pointer capture.
  if(event.type==='pointerup')movePress(event);
  const down=start;start=null;
  if(event.type==='pointerup'){
    if(down.portrait)releasePortrait();
    if(!moved){
      if(down.portrait)void clickSound.play();
      window.widget.gesture({type:'click'});
    }
  }else cancelFeedback();
  window.widget.gesture({type:'end'});
}
function cancelPress(){
  cancelFeedback();
  if(!start)return;
  const id=start.id;start=null;
  if(button.hasPointerCapture(id))button.releasePointerCapture(id);
  window.widget.gesture({type:'end'});
}
button.addEventListener('pointerup',end);button.addEventListener('pointercancel',end);button.addEventListener('lostpointercapture',end);
window.widget.activity?.(active=>{
  inactive=!active;
  if(inactive)cancelPress();else render();
  window.pausePortraits?.(inactive);
});
window.addEventListener('pagehide',cancelPress);
window.addEventListener('languagechange',()=>{render();renderTokens();});setInterval(render,1000);render();renderTokens();
