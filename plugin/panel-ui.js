"use strict";

// UXP uses native text buttons in Photoshop. Use a focusable group for
// composite labels, with the same semantics as the prompt library icons.
function create(document){
  function element(tag,cls,text){
    const node=document.createElement(tag);
    node.className=cls;
    if(text!==undefined)node.textContent=text;
    return node;
  }
  function icon(name,size=16){
    const glyph=element("span","uiGlyph");
    glyph.setAttribute("aria-hidden","true");
    glyph.style.width=glyph.style.height=size+"px";
    for(const tone of ["light","dark"]){
      const image=element("img","uiGlyph-"+tone);
      image.setAttribute("alt","");
      image.src="icons/ui-"+name+"-"+tone+".png";
      glyph.appendChild(image);
    }
    return glyph;
  }
  function disable(node,value){
    node.disabled=!!value;
    if(node.panelControl){
      node.setAttribute("aria-disabled",String(!!value));
      node.setAttribute("tabindex",value?"-1":"0");
    }
  }
  function activate(node,action){
    node.panelControl=true;
    node.setAttribute("role","button");
    disable(node,node.disabled);
    const invoke=()=>{if(!node.disabled)return action();};
    node.addEventListener("click",invoke);
    node.addEventListener("keydown",event=>{
      if(event.key==="Enter"||event.key===" "){
        event.preventDefault();
        if(!event.repeat)return invoke();
      }
    });
    return node;
  }
  function describe(node,text){
    node.setAttribute("aria-label",text);
    node.setAttribute("title",text);
  }
  function withIcon(node,name,label,action,size=16){
    describe(node,label);
    node.appendChild(icon(name,size));
    return activate(node,action);
  }
  function iconButton(name,label,action,size=16){
    return withIcon(element("div","uiIconButton"),name,label,action,size);
  }
  // UXP doesn't reliably animate CSS keyframes. Keep the dots mounted and
  // change only two opacities per step. The caller owns the elapsed clock.
  const running=new WeakMap();
  function startProgress(node){
    const ring=element("span","runSpinner"),dots=[];
    ring.setAttribute("aria-hidden","true");
    for(const [left,top] of [[6,0],[10,2],[12,6],[10,10],[6,12],[2,10],[0,6],[2,2]]){
      const dot=element("span","runDot");
      dot.style.left=left+"px";
      dot.style.top=top+"px";
      dot.style.opacity=dots.length<3?"1":".32";
      ring.appendChild(dot);
      dots.push(dot);
    }
    const phase=element("span","runPhase"),time=element("span","runClock");
    const separator=element("span","runSeparator");
    separator.setAttribute("aria-hidden","true");
    const state={phase,time,previous:[],label:node.idleLabel||node.getAttribute?.("aria-label")||""};
    while(node.firstChild){
      state.previous.push(node.firstChild);
      node.removeChild(node.firstChild);
    }
    for(const child of [ring,phase,separator,time])node.appendChild(child);
    node.setAttribute("aria-busy","true");
    running.set(node,state);
    let step=0,reduce=false;
    if(typeof window!=="undefined"){
      try{reduce=window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;}
      catch(_){ /* Older hosts may reject the media query. */ }
    }
    try{
      if(!reduce)state.timer=setInterval(()=>{
        if(running.get(node)!==state||document.hidden||node.isConnected===false)return;
        dots[step].style.opacity=".32";
        dots[(step+3)%8].style.opacity="1";
        step=(step+1)%8;
      },125);
    }catch(_){ /* The static ring, phase and clock still work without animation. */ }
    return state;
  }
  function progress(node,phase,seconds){
    const state=running.get(node)||startProgress(node);
    const total=Number.isFinite(seconds)&&seconds>=0?Math.floor(seconds):0;
    const clock=String(Math.floor(total/60)).padStart(2,"0")+":"+String(total%60).padStart(2,"0");
    if(state.text===phase&&state.clock===clock)return;
    if(state.text!==phase)state.phase.textContent=state.text=phase;
    if(state.clock!==clock)state.time.textContent=state.clock=clock;
    node.setAttribute("aria-label",phase+"，已用时 "+clock);
  }
  function clearProgress(node){
    const state=running.get(node);
    if(!state)return;
    running.delete(node);
    if(state.timer!=null)clearInterval(state.timer);
    while(node.firstChild)node.removeChild(node.firstChild);
    for(const child of state.previous)node.appendChild(child);
    node.setAttribute("aria-label",state.label);
    node.setAttribute("aria-busy","false");
  }
  function label(node,action){
    clearProgress(node);
    if(node.idleLabel===action)return;
    node.idleLabel=action;
    node.setAttribute("aria-label",action);
    while(node.firstChild)node.removeChild(node.firstChild);
    node.appendChild(element("span","runText",action));
  }
  return {icon,iconButton,withIcon,describe,activate,disable,label,progress,clearProgress,element};
}
module.exports={create};
