(()=>{
  const fields=['dialogue-first','dialogue-second'].map(id=>document.getElementById(id)),drafts=[];
  const editableFields=[...fields,...['custom-base-hex','custom-accent-hex','character-width-value','character-size-value','sound-volume-value'].map(id=>document.getElementById(id))];
  const message=document.getElementById('dialogue-message'),save=document.getElementById('dialogue-save');
  const model=window.dialogueModel;
  let saved=null,editing=false,revision=0;
  const groups=fields.map(field=>{const group=document.createElement('div');group.id=field.id+'-presets';group.className='dialogue-presets';group.setAttribute('role','group');field.closest('label').after(group);return group;});
  const help=document.createElement('p');help.className='character-help';help.dataset.i18n='预设可编辑，保存生效；{重置时间}如 3天21小时。';document.querySelector('.dialogue-actions').before(help);
  function paintPresets(){for(const [i,group]of groups.entries())for(const button of group.querySelectorAll('button')){button.disabled=!saved;button.setAttribute('aria-pressed',String(fields[i].value===button.dataset.template));}}
  function setDraft(i,line){
    const display=model.editableLine(line,i,saved.address,window.uiText.language);
    drafts[i]={line,display};
    fields[i].value=display;
  }
  const unchanged=i=>drafts[i]&&fields[i].value===drafts[i].display;
  function renderPresets(){
    for(const [i,rows]of model.presets(window.uiText.language).entries()){
      const group=groups[i];group.replaceChildren();group.setAttribute('aria-label',window.uiText.t(i?'第二段预设':'第一段预设'));
      for(const preset of rows){
        const button=document.createElement('button');button.type='button';button.dataset.preset=preset.id;
        button.dataset.template=model.editablePreset(preset.template,saved?.address||'主人',window.uiText.language);
        button.textContent=window.uiText.t(preset.label);button.setAttribute('aria-controls',fields[i].id);
        button.addEventListener('click',()=>{if(!saved)return;finish();revision++;setDraft(i,preset.template);paintPresets();show('预设已填入，可以继续编辑；保存后生效。');});
        group.append(button);
      }
    }
    help.textContent=window.uiText.t(help.dataset.i18n);paintPresets();
  }
  const fill=value=>{value.lines.forEach((line,i)=>setDraft(i,line));renderPresets();};
  const show=text=>{message.dataset.i18n=text;message.textContent=window.uiText.t(text);};
  for(const field of fields)field.disabled=true;
  window.widget.dialogueRead().then(value=>{if(!value)return;saved=value;fill(value);for(const field of fields)field.disabled=false;}).catch(()=>show('对话设置读取失败。'));
  renderPresets();window.addEventListener('languagechange',()=>{
    // Keep in-progress edits (even an empty string) exactly as typed.
    for(const i of fields.keys())if(unchanged(i))setDraft(i,drafts[i].line);
    renderPresets();
  });
  for(const [i,field]of fields.entries())field.addEventListener('input',()=>{revision++;drafts[i]=null;paintPresets();});
  function finish(){if(!editing)return;editing=false;window.widget.dialogueFocus(false).catch(()=>{});}
  async function activate(field){
    if(editing||!saved)return;editing=true;
    try{const result=await window.widget.dialogueFocus(true);if(!result.ok){editing=false;field.blur();}else if(editing)field.focus();}catch{editing=false;field.blur();show('对话保存失败。');}
  }
  for(const field of editableFields){
    field.addEventListener('pointerdown',()=>activate(field));
    field.addEventListener('focus',()=>activate(field));
    field.addEventListener('blur',()=>queueMicrotask(()=>{if(!editableFields.includes(document.activeElement))finish();}));
  }
  document.addEventListener('pointerdown',event=>{if(!editableFields.includes(event.target)){finish();if(editableFields.includes(document.activeElement))document.activeElement.blur();}},true);
  window.widget.layout(value=>{if(!value.expanded){finish();if(editableFields.includes(document.activeElement))document.activeElement.blur();}});
  window.addEventListener('blur',()=>{finish();if(editableFields.includes(document.activeElement))document.activeElement.blur();});
  save.addEventListener('click',async()=>{
    if(!saved)return;finish();save.disabled=true;
    try{
      const submitted=revision;
      const lines=fields.map((field,i)=>unchanged(i)?drafts[i].line:field.value);
      const value=model.validate({address:saved.address,lines});
      const result=await window.widget.dialogueSave(value);
      if(result.ok){saved=value;if(revision===submitted)fill(value);}
      if(revision===submitted||!result.ok)show(result.ok?'对话已保存。':result.error||'对话保存失败。');
    }
    catch(e){show(e.message);}finally{save.disabled=false;}
  });
  document.getElementById('dialogue-cancel').addEventListener('click',()=>{finish();revision++;if(saved)fill(saved);show('');});
})();
