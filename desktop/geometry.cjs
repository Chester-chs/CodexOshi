// Never pass [] to Electron: it restores the entire transparent surface.
const tiny = () => [{x:0,y:0,width:1,height:1}];
const SIZE = {width:96,height:80};
const {DEFAULT:COMPACT,LIMIT:ROLE_LIMIT}=require('./ui/portrait-size.js');
const {DEFAULT:PANEL,MAX:PANEL_LIMIT,validSize}=require('./ui/panel-model.js');
const MAX_AREA=ROLE_LIMIT.width*ROLE_LIMIT.height+PANEL_LIMIT.width*PANEL_LIMIT.height;
const EDGE = 24;
function residentSize(requested,width,height,docked=true,reference={width:1280,height:1000}){
  // Host-window shrink is independent of the user's width and size controls.
  // A size-dependent cap would scale the other axis down when a slider grows.
  if(!reference||!['width','height'].every(k=>Number.isFinite(reference[k])&&reference[k]>0))reference={width:1280,height:1000};
  const scale=docked?Math.min(1,width/reference.width,height/reference.height):1;
  return {width:Math.max(1,Math.round(requested.width*scale)),height:Math.max(1,Math.round(requested.height*scale))};
}
// UI Automation reports client-relative physical bounds. Normalize against its
// sampled viewport, including while a fresh measurement follows a host resize.
function composerBox(height,width,composer){
  if(!composer||!['x','y','width','height','viewportWidth','viewportHeight'].every(k=>Number.isFinite(composer[k]))||
    composer.x<0||composer.y<0||composer.width<=0||composer.height<=0||composer.viewportWidth<=0||composer.viewportHeight<=0||
    composer.x+composer.width>composer.viewportWidth+1||composer.y+composer.height>composer.viewportHeight+1)return null;
  return {x:composer.x*width/composer.viewportWidth,y:composer.y*height/composer.viewportHeight,
    width:composer.width*width/composer.viewportWidth,height:composer.height*height/composer.viewportHeight};
}
function inputInset(height,width,requested,composer,surface){
  const box=composerBox(height,width,composer);
  if(!box||!requested)return EDGE;
  const r=layout(null,width,height,false,0,requested).regions[0],gap=12;
  const overlaps=projectSurface(r,surface).some((part,i)=>part.x<box.x+box.width&&part.x+part.width>box.x&&
    part.y<box.y+box.height&&part.y+part.height>box.y&&(i>0||surface?.animated||maskIntersects(surface,part,box)));
  return overlaps?Math.max(EDGE,Math.ceil(height-box.y+gap)):EDGE;
}
// A multiline editor can leave too little room for a scaled portrait. Reserve
// a real click target in the largest clear strip. Never persist this fallback.
function compactSpace(width,height,composer){
  const box=composerBox(height,width,composer);
  if(!box||width<EDGE+126||height<EDGE+14)return null;
  const w=126,right=width-EDGE,bottom=height-EDGE;
  const above=Math.floor(box.y)-2,below=bottom-Math.ceil(box.y+box.height)-2;
  const left=Math.floor(box.x)-2;
  if(right-w>=box.x+box.width+2&&bottom>=42)return {x:right-w,y:bottom-42,width:w,height:42};
  if(above>=42)return {x:right-w,y:above-42,width:w,height:42};
  if(below>=42)return {x:right-w,y:bottom-42,width:w,height:42};
  if(left>=w&&bottom>=42)return {x:left-w,y:bottom-42,width:w,height:42};
  if(above>=14&&above>=below)return {x:right-w,y:0,width:w,height:above};
  if(below>=14)return {x:right-w,y:bottom-below,width:w,height:below};
  return null;
}
// Use the same fractional fit and right alignment as resident-content. Empty
// canvas gutters are neither part of the footer nor a reason to move the pet.
function projectSurface(r,surface,alignRight=true){
  if(!surface)return [r];
  const scale=Math.min(r.width/surface.width,r.height/surface.height);
  const x=r.x+(alignRight?r.width-surface.width*scale:0);
  return surface.parts.map(p=>({x:x+p.x*scale,y:r.y+p.y*scale,width:p.width*scale,height:p.height*scale}));
}
function maskIntersects(surface,art,box){
  if(!surface?.mask)return true;
  const {mask,source,mirrored}=surface;
  const left=Math.max(0,(box.x-art.x)/art.width),right=Math.min(1,(box.x+box.width-art.x)/art.width);
  const top=Math.max(0,(box.y-art.y)/art.height),bottom=Math.min(1,(box.y+box.height-art.y)/art.height);
  const col=t=>(source.x+t*source.width)/mask.step,row=t=>(source.y+t*source.height)/mask.step;
  const x0=Math.floor(col(mirrored?1-right:left)),x1=Math.min(mask.width,Math.ceil(col(mirrored?1-left:right)));
  const y0=Math.floor(row(top)),y1=Math.min(mask.height,Math.ceil(row(bottom)));
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
    const i=y*mask.width+x;
    if(mask.bits[i>>3]&(1<<(i&7)))return true;
  }
  return false;
}
function measuredSurface(value,base){
  if(!value||value.width!==base.width||value.height!==base.height||typeof value.mirrored!=='boolean')return null;
  const {art,source,footer,mask}=value;
  const valid=(p,w,h)=>p&&[p.x,p.y,p.width,p.height].every(Number.isFinite)&&p.x>=-.001&&p.y>=-.001&&
    p.width>0&&p.height>0&&p.x+p.width<=w+.001&&p.y+p.height<=h+.001;
  const bar={x:footer?.x,y:base.height-46,width:footer?.width,height:42};
  if(!valid(art,base.width,base.height-52)||!valid(bar,base.width,base.height)||!valid(source,1024,1024))return null;
  if(mask){
    if(![mask.width,mask.height,mask.step].every(n=>Number.isInteger(n)&&n>0)||
      mask.width>256||mask.height>256||mask.step>4||!ArrayBuffer.isView(mask.bits)||mask.bits.BYTES_PER_ELEMENT!==1||
      mask.bits.byteLength!==Math.ceil(mask.width*mask.height/8)||!valid(source,mask.width*mask.step,mask.height*mask.step))return null;
  }
  return {...base,mirrored:value.mirrored,animated:value.animated===true,parts:[art,bar],source,mask};
}
function shape(value,width,height,sizes=[SIZE]) {
  if(!Array.isArray(sizes)||!sizes.length||sizes.length>2||!sizes.every((s,i)=>{const cap=i?PANEL_LIMIT:ROLE_LIMIT;return s&&Number.isInteger(s.width)&&Number.isInteger(s.height)&&s.width>0&&s.height>0&&s.width<=cap.width&&s.height<=cap.height;}))return tiny();
  if (!Number.isInteger(width) || !Number.isInteger(height) || width<1 || height<1 || width>32768 || height>32768 || !Array.isArray(value) || !value.length || value.length>64) return tiny();
  let area=0;
  for (const r of value) {
    if (!r || !['x','y','width','height'].every(k => Number.isInteger(r[k]) && Math.abs(r[k])<=32768) ||
        r.x<0 || r.y<0 || r.width<=0 || r.height<=0 || r.x+r.width>width-EDGE || r.y+r.height>height-EDGE) return tiny();
    area += r.width*r.height;
  }
  // Both the actual layout budget and hard profile caps remain mandatory.
  if (area>sizes.reduce((sum,s)=>sum+s.width*s.height,0)||area>MAX_AREA||value.length>sizes.length||
      value.some((r,i)=>r.width>sizes[i].width||r.height>sizes[i].height)) return tiny();
  return value.map(({x,y,width,height})=>({x,y,width,height}));
}
function viewport(width,height,dpi) {
  if (![width,height,dpi].every(Number.isFinite) || dpi<48 || dpi>768 || width<1 || height<1) throw new Error('Invalid host viewport');
  return {width:Math.max(1,Math.round(width*96/dpi)),height:Math.max(1,Math.round(height*96/dpi))};
}
function position(x,y,width,height,size=SIZE,rightInset=EDGE) {
  return {x:Math.round(Math.max(8,Math.min(Number.isFinite(x)?x:8,width-size.width-rightInset))),
    y:Math.round(Math.max(8,Math.min(Number.isFinite(y)?y:8,height-size.height-EDGE)))};
}
function snap(widget,width,height,size){
  const point=position(widget.x,widget.y,width,height,size);
  for(const [axis,total,side] of [['x',width,size.width],['y',height,size.height]]){
    const end=Math.max(8,total-side-EDGE);if(point[axis]-8<=12)point[axis]=8;else if(end-point[axis]<=12)point[axis]=end;
  }return point;
}
function layout(widget,width,height,expanded=false,windowCount=0,requested=COMPACT,requestedPanel=PANEL,panelOffset=null,speech=false,bottomInset=EDGE){
  if(!requested||!['width','height'].every(k=>Number.isInteger(requested[k])&&requested[k]>0&&requested[k]<=ROLE_LIMIT[k]))requested=COMPACT;
  bottomInset=Math.max(EDGE,Math.min(Number.isFinite(bottomInset)?bottomInset:EDGE,Math.max(EDGE,height-9)));
  const scale=Math.min(1,Math.max(1,width-EDGE-8)/requested.width,Math.max(1,height-bottomInset-8)/requested.height);
  const compact={width:Math.max(1,Math.round(requested.width*scale)),height:Math.max(1,Math.round(requested.height*scale))};
  const point=position(widget?.x??width-compact.width-EDGE,widget?.y??height-compact.height-bottomInset,width,height,compact);
  const regions=[{...point,...compact}],sizes=[compact];
  if(expanded){
    if(speech){requestedPanel={width:280,height:152};}else if(!validSize(requestedPanel))requestedPanel=PANEL;
    const panel={width:Math.max(1,Math.min(requestedPanel.width,width-EDGE-8)),height:Math.max(1,Math.min(requestedPanel.height,height-EDGE-8))};
    const left=point.x-panel.width-12,right=point.x+compact.width+12;
    let p=position(left>=8?left:right,point.y,width,height,panel);
    if(speech&&point.y-panel.height-12>=8)p=position(point.x+(compact.width-panel.width)/2,point.y-panel.height-12,width,height,panel);
    if(left<8&&right+panel.width>width-EDGE){p=position(point.x,point.y-panel.height-12>=8?point.y-panel.height-12:point.y+compact.height+12,width,height,panel);}
    if(panelOffset&&['x','y'].every(k=>Number.isFinite(panelOffset[k])&&Math.abs(panelOffset[k])<=32768))p=position(point.x+panelOffset.x,point.y+panelOffset.y,width,height,panel);
    regions.push({...p,...panel});sizes.push(panel);
  }
  return {widget:point,regions,sizes,expanded};
}
module.exports={shape,viewport,position,layout,snap,residentSize,inputInset,compactSpace,projectSurface,maskIntersects,measuredSurface,SIZE,COMPACT,PANEL,EDGE,ROLE_LIMIT,PANEL_LIMIT,MAX_AREA};
