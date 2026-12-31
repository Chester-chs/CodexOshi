(()=>{
  const $=id=>document.getElementById(id);
  let snapshot={active:null,characters:[]},timer,panStart,content=null,lastSize='',reportedWidth=199,dockRight=false,mirrored=false;
  const pendingSettings=new Map();
  const active=()=>snapshot.characters.find(c=>c.name===snapshot.active),error=text=>{$('character-error').dataset.i18n=text;$('character-error').textContent=window.uiText.t(text);};
  function displayNumber(id,value){if(document.activeElement!==$(id))$(id).value=value;}
  function reportSize(view){
    const dimensions=content?.key===view.url+'|'+view.settings.background?content:{contentWidth:199,contentHeight:280};
    const framing=window.portraitGeometry.portraitContentSize(dimensions.contentWidth,dimensions.contentHeight,view.settings.zoom);
    const value={contentWidth:framing.width,contentHeight:framing.height,targetHeight:view.settings.targetHeight??280,zoom:view.settings.zoom??1,...(view.settings.targetWidth==null?{}:{targetWidth:view.settings.targetWidth})},key=JSON.stringify(value);
    reportedWidth=value.targetWidth??window.portraitGeometry.portraitSize(value.contentWidth,value.contentHeight,value.targetHeight,value.zoom>1).width;
    $('character-width').value=reportedWidth;displayNumber('character-width-value',reportedWidth);
    if(key!==lastSize){lastSize=key;window.widget.characterSize(value);}
  }
  let lastSurface='',lastMask=null;
  function sizeFooter(frame){
    const canvas=$('character-canvas'),footer=document.querySelector('.compact-line');
    if(!footer||!canvas.clientWidth)return;
    const bounds=window.portraitGeometry.portraitFooter(frame,canvas.width,canvas.clientWidth,dockRight);
    if(mirrored&&!dockRight)bounds.x=canvas.clientWidth-bounds.x-bounds.width;
    Object.assign(footer.style,{left:bounds.x+'px',right:'auto',width:bounds.width+'px'});
    if(!frame||!canvas.clientHeight||!frame.width||!frame.height)return;
    const sx=canvas.clientWidth/canvas.width,sy=canvas.clientHeight/canvas.height;
    // Keep the feet planted, including when the art is letterboxed or flipped.
    // Shift the anchor towards a flush edge instead of clipping the expansion.
    const grow=Math.min(.05,Math.max(0,canvas.width/frame.width-1));
    const center=frame.x+frame.width/2;
    const origin=grow?Math.max(frame.x+frame.width-(canvas.width-frame.x-frame.width)/grow,
      Math.min(center,frame.x+frame.x/grow)):center;
    canvas.style.transformOrigin=(origin*sx)+'px '+((frame.y+frame.height)*sy)+'px';
    canvas.dataset.pressWidth=String(1+grow);
    // Reserve a source pixel for filtering. A full-height portrait may have
    // very little headroom, especially at high DPI or after a custom pan.
    canvas.dataset.reboundHeight=String(1+Math.min(.012,Math.max(0,(frame.y-1.5)/frame.height)));
    const source=frame.source||{x:0,y:0,width:live.bitmap.width,height:live.bitmap.height};
    const art={x:(mirrored?canvas.width-frame.x-frame.width:frame.x)*sx,y:frame.y*sy,width:frame.width*sx,height:frame.height*sy};
    const surface={width:canvas.clientWidth,height:canvas.clientHeight+52,mirrored,animated:live.animated,art,source,footer:bounds};
    const key=JSON.stringify(surface);
    if(key!==lastSurface||lastMask!==live.mask){
      lastSurface=key;lastMask=live.mask;
      window.widget.characterSurface?.({...surface,mask:live.mask});
    }
  }
  const live=new LocalImagePlayer($('character-canvas'),()=>{},value=>{content=value;reportSize(characterView.characterView(active()));},sizeFooter),preview=new LocalImagePlayer($('character-processed'),(text,bad)=>{$('character-processing').dataset.i18n=text;$('character-processing').textContent=window.uiText.t(text);if(bad)error(text);});
  let paused=false;
  window.pausePortraits=value=>{
    paused=value;
    live.pause(paused||$('character-stage').hidden);
    preview.pause(paused||$('character-panel').hidden||$('details').hidden);
  };
  window.updatePortraitActivity=()=>window.pausePortraits(paused);
  window.resizeCharacter=(width,height,right=false,flip=false)=>{const changed=mirrored!==flip;dockRight=right;mirrored=flip;const scale=window.devicePixelRatio||1;live.resize(Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(window.portraitGeometry.stageHeight(height)*scale)),dockRight);if(changed)live.draw();};
  async function action(value){try{const q=await window.widget.characterAction({...value,language:window.uiText.language});if(!q.ok)error(q.error);else error('');return q;}catch{error('角色操作失败，请重试。');return {ok:false};}}
  window.renderCharacter=()=>{if(window.codiEnabled===false)return;const view=characterView.characterView(active());reportSize(view);live.load(view.url,view.settings.background);live.frame(view.settings);};
  function renderPreview(){const view=characterView.characterView(active());$('character-original').src=view.url;preview.frame(view.settings);preview.load(view.url,view.settings.background);}
  function render(){
    const role=active(),list=$('character-list');list.replaceChildren();if(!role){const hint=document.createElement('span');hint.textContent=window.uiText.t('上传立绘，即可添加角色');list.append(hint);}
    for(const c of snapshot.characters){const button=document.createElement('button');button.textContent=c.name;button.setAttribute('aria-pressed',String(c.name===snapshot.active));button.onclick=()=>{flush();action({action:'select',name:c.name});};list.append(button);}
    for(const id of ['character-rename','character-delete','character-background','character-width','character-width-value','character-size','character-size-value','character-reset'])$(id).disabled=!role;
    $('character-background').checked=role?.settings.background??true;$('character-size').value=role?.settings.targetHeight??280;displayNumber('character-size-value',role?.settings.targetHeight??280);renderPreview();window.renderCharacter();
  }
  function flush(){clearTimeout(timer);const role=active(),draft=role&&pendingSettings.get(role.name);if(draft)action({action:'settings',name:role.name,patch:{...draft}}).then(result=>{if(result.ok&&pendingSettings.get(role.name)===draft)pendingSettings.delete(role.name);});}
  function changed(patch){const role=active();if(!role)return;Object.assign(role.settings,patch);pendingSettings.set(role.name,{...role.settings});$('character-size').value=role.settings.targetHeight??280;displayNumber('character-size-value',role.settings.targetHeight??280);renderPreview();window.renderCharacter();clearTimeout(timer);timer=setTimeout(flush,150);}
  window.widget.characters(value=>{for(const role of value.characters){const draft=pendingSettings.get(role.name);if(draft)Object.assign(role.settings,draft);}snapshot=value;render();});
  $('character-rename').onclick=()=>active()&&action({action:'rename',name:active().name});$('character-delete').onclick=()=>active()&&action({action:'delete',name:active().name});
  $('character-upload').onclick=()=>{flush();action({action:'import'});};
  $('character-background').onchange=()=>changed({background:$('character-background').checked});
  $('character-width').oninput=()=>changed({targetWidth:Number($('character-width').value)});$('character-width').onchange=flush;
  $('character-size').oninput=()=>changed({targetHeight:Number($('character-size').value)});$('character-size').onchange=flush;
  for(const [id,key,min,max]of [['character-width-value','targetWidth',126,672],['character-size-value','targetHeight',180,420]]){
    const field=$(id),current=()=>key==='targetWidth'?reportedWidth:active()?.settings.targetHeight??280;
    field.oninput=()=>{const value=field.valueAsNumber;if(Number.isInteger(value)&&value>=min&&value<=max)changed({[key]:value});};
    field.onchange=()=>{field.value=current();flush();};
    field.onblur=()=>{field.value=current();};
  }
  $('character-reset').onclick=()=>{changed({zoom:1,x:0,y:0,targetHeight:280,targetWidth:null});flush();};
  const canvas=$('character-processed');canvas.onpointerdown=event=>{const role=active();if(!role||event.button!==0)return;event.preventDefault();canvas.setPointerCapture(event.pointerId);panStart={clientX:event.clientX,clientY:event.clientY,x:role.settings.x,y:role.settings.y};};
  canvas.onpointermove=event=>{if(!panStart)return;const r=canvas.getBoundingClientRect();changed({x:Math.max(-1,Math.min(1,panStart.x+2*(event.clientX-panStart.clientX)/r.width)),y:Math.max(-1,Math.min(1,panStart.y+2*(event.clientY-panStart.clientY)/r.height))});};
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=()=>{if(panStart){panStart=null;flush();}};
  window.addEventListener('languagechange',render);render();
  // All quota/token/character listeners must exist before the startup snapshots.
  window.widget.ready();
})();
