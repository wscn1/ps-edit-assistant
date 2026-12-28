"use strict";

// Cleanup is scoped to the live in-memory list. Never enumerate a folder to
// answer "select all": inputs, masks and files saved by the user are separate.
function mount({document,ui,history,isBusy,isProtected,guarded,remove,closeTools,status}) {
  const get=id=>document.getElementById(id);
  const selected=new Set();
  let managing=false, armed=null, batch=null;

  function disarm() {
    if(!armed)return;
    const {trigger,timer}=armed;
    armed=null;
    clearTimeout(timer);
    trigger.className="uiIconButton";
    trigger.setAttribute("aria-pressed","false");
    ui.describe(trigger,"删除此结果");
  }
  function outside(event) {
    if(!armed)return;
    for(let p=event.target;p;p=p.parentNode)if(p===armed.trigger)return;
    disarm();
  }
  function eligible(entry) {
    return !entry.removed && !isProtected(entry);
  }
  function eliminate(entries,silent) {
    const live=new Set(history);
    const targets=entries.filter(e=>live.has(e)&&eligible(e));
    if(!targets.length)return;
    manage(false);
    closeTools();
    return guarded(async()=>{
      let count=0;
      for(const entry of targets) {
        if(!eligible(entry))continue;
        try { await remove(entry); count++; } catch (_) { /* Keep an undeleted original accessible. */ }
      }
      refresh();
      if(count!==targets.length)status((targets.length-count)+" 张结果暂时无法删除，已保留。",true);
      else if(!silent)status("已清理 "+count+" 张结果。");
    });
  }
  function trash(entry,trigger) {
    if(isBusy() || managing || !eligible(entry) || !history.includes(entry))return;
    const ready=armed?.entry===entry && armed.trigger===trigger && Date.now()<armed.until;
    disarm();
    if(ready)return eliminate([entry],true);
    closeTools();
    const action=armed={entry,trigger,until:Date.now()+4000};
    trigger.className="uiIconButton trashArmed";
    trigger.setAttribute("aria-pressed","true");
    trigger.setAttribute("aria-label","再次点击删除此结果");
    action.timer=setTimeout(()=>{if(armed===action)disarm();},4000);
  }
  function style(entry) {
    const blocked=!eligible(entry), checked=selected.has(entry);
    entry.resultRow.style.display=managing?"none":"flex";
    if(entry.placeAtSource)entry.placeAtSource.style.display=!managing&&entry.snapshot?"block":"none";
    entry.select.style.display=managing?"block":"none";
    entry.select.className="resultSelect"+(checked?" active":"")+(entry.previewFailed?" noThumb":"");
    const text=blocked?"任务待完成":checked?"取消选择":"选择此图";
    entry.select.textContent=entry.previewFailed?text:checked?"✓":"";
    entry.select.setAttribute("aria-pressed",String(checked));
    ui.describe(entry.select,text);
    ui.disable(entry.select,blocked||isBusy());
    ui.disable(entry.trash,blocked||isBusy());
    if(!armed || armed.entry!==entry)ui.describe(entry.trash,blocked?"任务待完成，暂时无法清理":"删除此结果");
  }
  function refresh() {
    const total=history.length, available=new Set(history.filter(eligible));
    get("historyCount").textContent=total?"结果 · "+total:"结果";
    get("empty").style.display=total?"none":"block";
    get("manageResults").style.display=total&&!managing?"block":"none";
    get("manageResults").disabled=isBusy()||!available.size;
    for(const entry of selected)if(!available.has(entry))selected.delete(entry);
    const count=selected.size, skipped=total-available.size;
    get("cleanupAll").textContent=count&&count===available.size?"取消全选":"全选";
    get("cleanupAll").disabled=!available.size||isBusy();
    get("cleanupConfirm").disabled=!count||isBusy();
    get("cleanupConfirm").className=batch?"active":"";
    get("cleanupConfirm").textContent=batch?"确认删除":"删除所选";
    get("cleanupHint").textContent=batch?"将删除 "+count+" 张临时结果，请先保存需要的图片。":
      "已选 "+count+" / "+available.size+" 张"+(skipped?" · "+skipped+" 张任务待完成":"");
    for(const entry of history)style(entry);
  }
  function manage(open) {
    disarm();
    batch=null;
    selected.clear();
    if(open){closeTools();status("");}
    managing=open;
    get("app").className=open?"cleaning":"";
    get("cleanupPanel").style.display=open?"block":"none";
    refresh();
  }
  function toggle(entry) {
    if(!managing||isBusy()||!eligible(entry))return;
    if(selected.has(entry))selected.delete(entry);else selected.add(entry);
    batch=null;
    refresh();
  }
  function confirm() {
    if(!managing||isBusy()||!selected.size)return;
    // Confirm the exact set originally selected, never results added later.
    const live=new Set(history);
    if(batch && batch.length===selected.size && batch.every(e=>selected.has(e)&&eligible(e)&&live.has(e)))
      return eliminate(batch,false);
    batch=Array.from(selected).filter(eligible);
    refresh();
  }
  function bind(entry) {
    entry.trash=ui.iconButton("trash","删除此结果",()=>trash(entry,entry.trash),20);
    entry.trash.setAttribute("aria-pressed","false");
    entry.trash.addEventListener("blur",()=>{if(armed?.entry===entry)disarm();});
    entry.resultRow.appendChild(entry.trash);
    entry.select=ui.element("button","resultSelect");
    entry.select.addEventListener("click",()=>toggle(entry));
    entry.preview.addEventListener("click",()=>toggle(entry));
    entry.card.appendChild(entry.select);
    refresh();
  }
  get("manageResults").addEventListener("click",()=>{if(!isBusy() && history.some(eligible))manage(true);});
  get("cleanupCancel").addEventListener("click",()=>manage(false));
  get("cleanupAll").addEventListener("click",()=>{
    if(!managing||isBusy())return;
    const available=history.filter(eligible),all=available.every(entry=>selected.has(entry));
    selected.clear();
    if(!all)for(const entry of available)selected.add(entry);
    batch=null;
    refresh();
  });
  get("cleanupConfirm").addEventListener("click",confirm);
  document.addEventListener?.("pointerdown",outside,true);
  document.addEventListener?.("click",outside,true);
  document.addEventListener?.("keydown",e=>{
    if(e.key==="Escape"){
      disarm();
      if(managing)manage(false);
      else closeTools();
    }
  },true);
  return {bind,refresh,disarm,reset(){if(managing)manage(false);else disarm();}};
}

module.exports={mount};
