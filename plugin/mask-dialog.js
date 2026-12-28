"use strict";
const masks = require("./mask-editor.js");
const core = require("./core.js");

// The draft owns only new strokes. Never mutate a saved stroke (it can also
// belong to a paused job). A clear operation can itself be undone.
function createDraft(saved) {
  const strokes=saved.slice(), undo=[], redo=[];
  let active=null;
  return {
    strokes,
    get active(){return active;},
    get canUndo(){return undo.length>0 || strokes.length>0;},
    get canRedo(){return redo.length>0;},
    begin(size,erase) {
      active={size,erase,points:[]};
      redo.length=0;
      strokes.push(active);
    },
    end(){active=null;},
    clear(){
      if(!strokes.length)return;
      undo.push(strokes.splice(0));
      redo.length=0;
    },
    undo(){
      if(strokes.length)redo.push(strokes.pop());
      else if(undo.length){for(const s of undo.pop())strokes.push(s);redo.push(null);}
    },
    redo(){
      if(!redo.length)return;
      const item=redo.pop();
      if(item)strokes.push(item);
      else undo.push(strokes.splice(0));
    }
  };
}
function fit(width,height,maxW,maxH) {
  const scale=Math.min(maxW/width,maxH/height);
  return {w:Math.max(1,Math.round(width*scale)),h:Math.max(1,Math.round(height*scale))};
}

// UXP can expose a 2D canvas without presenting its contents inside a modal.
// Update one transparent bitmap from the actual coverage. No repaint loop or
// dependency on panel timers while the host is running a native dialog.
function renderer(overlay,w,h,fail) {
  let pixels,mono=false,dirty=false,lastPaint=0;
  function flush(){
    if(!dirty)return;
    dirty=false;
    if(!mono && pixels.indexOf(0)<0) {
      overlay.style.display="none";
      return;
    }
    try {
      const bytes=mono ? masks.encodeGray(w,h,pixels)
        : masks.encodeOverlay(w,h,pixels,[255,76,72,145]);
      overlay.src="data:image/png;base64,"+core.encode(bytes);
      overlay.style.display="block";
      lastPaint=Date.now();
    } catch (_) { fail(); }
  }
  return {
    redraw(strokes,blackWhite) {
      mono=blackWhite;
      pixels=masks.gray(w,h,strokes);
      dirty=true;
      flush();
    },
    segment(from,to,size,erase) {
      masks.stampSegment(pixels,w,h,from,to,size,erase);
      dirty=true;
      if(!from || Date.now()-lastPaint>=32)flush();
    },
    flush,
    hasPaint(){return pixels.indexOf(0)>=0;},
    dispose(){pixels=null;overlay.src="";}
  };
}

async function edit({document,width,height,image,strokes=[]}) {
  const dialog=document.getElementById("maskDialog");
  const draft=createDraft(strokes);
  const size={width:800,height:570};
  // UXP measures dialog content before resolving its percentage heights.
  // Give the workspace a real intrinsic height even during that first pass.
  const workspaceHeight=size.height-145;
  const {w,h}=fit(width,height,size.width-44,workspaceHeight);
  let mono=false,erase=false,invalid=false,accepted=false,closed=false;
  let pointer=null,rect=null,diameter=12;
  function el(parent,tag,cls,text) {
    const e=document.createElement(tag);
    if(cls)e.className=cls;
    if(text)e.textContent=text;
    parent.appendChild(e);
    return e;
  }
  function button(parent,label,action) {
    const b=el(parent,"button","",label);
    b.setAttribute("type","button");
    b.addEventListener("click",action);
    return b;
  }
  const root=el(dialog,"div","mdRoot");
  root.style.height=root.style.minHeight=(workspaceHeight+54+56)+"px";
  const tools=el(root,"div","mdTools");
  const brush=button(tools,"画笔",()=>tool(false));
  const eraser=button(tools,"橡皮擦",()=>tool(true));
  const slider=el(tools,"sp-slider","mdSize");
  slider.setAttribute("aria-label","画笔直径");
  for(const [k,v] of [["min",1],["max",30],["step",1],["value",diameter]])slider.setAttribute(k,String(v));
  slider.value=diameter;
  const label=el(tools,"div","mdPixels");
  const undo=button(tools,"撤销",()=>change("undo"));
  const redo=button(tools,"重做",()=>change("redo"));
  const clear=button(tools,"清空",()=>change("clear"));
  const toggle=button(tools,"黑白预览",()=>{end();mono=!mono;redraw();});
  const well=el(root,"div","mdWell");
  well.style.height=well.style.minHeight=workspaceHeight+"px";
  const frame=el(well,"div","mdFrame");
  frame.style.width=w+"px";frame.style.height=h+"px";
  const base=el(frame,"img","mdLayer");
  const overlay=el(frame,"img","mdLayer");
  overlay.style.display="none";
  const cursor=el(frame,"div","mdCursor");
  const hit=el(frame,"div","mdHit");
  // Keep the image, paint and pointer surfaces aligned at any screen scale.
  for(const layer of [base,overlay,hit]) {
    layer.style.width=w+"px";
    layer.style.height=h+"px";
  }
  hit.setAttribute("aria-label","重绘区域");
  const bottom=el(root,"div","mdBottom");
  const note=el(bottom,"div","mdNote");
  button(bottom,"取消",()=>dialog.close("cancel"));
  const save=button(bottom,"保存蒙版",()=>{
    end();
    if(invalid || !view.hasPaint())return;
    accepted=true;
    dialog.close("save");
  });
  save.className="primary";
  function failure(){
    if(closed)return;
    invalid=true;
    note.textContent="预览加载失败，请取消后重新打开。";save.disabled=true;
  }
  const view=renderer(overlay,w,h,failure);
  function update(){
    undo.disabled=!draft.canUndo;
    redo.disabled=!draft.canRedo;
    clear.disabled=!draft.strokes.length;
    save.disabled=invalid || !view.hasPaint();
    if(!invalid)note.textContent=width+" × "+height+"   ·   "+(mono?"黑色重绘，白色保留":"红色区域将重绘")+"   ·   "+draft.strokes.length+" 笔";
  }
  function tool(next){
    end();
    erase=next;
    brush.className=erase?"":"active";
    eraser.className=erase?"active":"";
    brush.setAttribute("aria-pressed",String(!erase));
    eraser.setAttribute("aria-pressed",String(erase));
  }
  function resize(){
    diameter=Math.min(30,Math.max(1,Number(slider.value)||12));
    label.textContent=Math.max(1,Math.round(diameter*Math.min(width,height)/100))+" px";
    const radius=Math.max(2,Math.min(w,h)*diameter/200);
    cursor.style.width=cursor.style.height=radius*2+"px";
    cursor.style.borderRadius=radius+"px";
  }
  function redraw(){
    toggle.className=mono?"active":"";
    toggle.setAttribute("aria-pressed",String(mono));
    toggle.textContent=mono?"叠加预览":"黑白预览";
    base.style.display=mono?"none":"block";
    view.redraw(draft.strokes,mono);
    update();
  }
  function change(action){
    end();draft[action]();redraw();
  }
  function move(event){
    if(invalid || (draft.active && event.pointerId!==pointer))return;
    if(!rect)rect=hit.getBoundingClientRect();
    if(!rect.width || !rect.height || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY))return;
    const x=(event.clientX-rect.left)/rect.width,y=(event.clientY-rect.top)/rect.height;
    if(x<0||y<0||x>1||y>1){leave();return;}
    const p=masks.point(x,y);
    const radius=Math.max(2,Math.min(w,h)*diameter/200);
    cursor.style.left=(p.x*w-radius)+"px";
    cursor.style.top=(p.y*h-radius)+"px";
    cursor.style.display="block";
    const stroke=draft.active;
    if(!stroke)return;
    const prev=stroke.points[stroke.points.length-1];
    if(prev && Math.hypot((p.x-prev.x)*w,(p.y-prev.y)*h)<.65)return;
    view.segment(prev,p,stroke.size,stroke.erase);
    stroke.points.push(p);
  }
  function end(event) {
    if(!draft.active || (event && event.pointerId!==pointer))return;
    const id=pointer;
    if(!draft.active.points.length)draft.strokes.pop();
    draft.end();
    view.flush();
    pointer=null;
    try{if(hit.releasePointerCapture)hit.releasePointerCapture(id);}catch(_){}
    update();
  }
  function leave(){
    cursor.style.display="none";rect=null;end();
  }
  hit.addEventListener("pointerdown",event=>{
    if(invalid || draft.active || event.button>0)return;
    if(event.preventDefault)event.preventDefault();
    rect=hit.getBoundingClientRect();
    pointer=event.pointerId;
    draft.begin(diameter,erase);
    try{if(hit.setPointerCapture)hit.setPointerCapture(pointer);}catch(_){}
    move(event);
  });
  hit.addEventListener("pointermove",move);
  hit.addEventListener("pointerup",event=>{if(draft.active)move(event);end(event);});
  hit.addEventListener("pointercancel",end);
  hit.addEventListener("lostpointercapture",end);
  hit.addEventListener("pointerleave",leave);
  slider.addEventListener("input",resize);
  slider.addEventListener("change",resize);
  root.addEventListener("keydown",event=>{
    if(!event.key)return;
    const key=event.key.toLowerCase();
    if(event.ctrlKey || event.metaKey) {
      if(key!=="z" && key!=="y")return;
      change(key==="y"||event.shiftKey?"redo":"undo");
    } else if(key==="b" || key==="e")tool(key==="e");
    else if(key==="[" || key==="]"){
      slider.value=Math.min(30,Math.max(1,diameter+(key==="]"?1:-1)));resize();
    } else return;
    event.preventDefault();event.stopPropagation();
  });
  try {
    base.addEventListener("error",failure);
    overlay.addEventListener("error",failure);
    base.src=image;
    tool(false);resize();redraw();
    await dialog.uxpShowModal({title:"局部重绘 · 绘制蒙版",size,resize:"none"});
    return accepted ? draft.strokes : null;
  } finally {
    closed=true;
    end();
    view.dispose();
    base.src="";
    while(dialog.firstChild)dialog.removeChild(dialog.firstChild);
  }
}
module.exports={edit};
