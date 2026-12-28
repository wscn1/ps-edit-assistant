"use strict";
const lib = require("./prompt-library.js");
const memoryKey = "prompt-browser-v1";
const examples = {"目标颜色及漆面材质":"例如 深海蓝金属漆","目标场景":"例如 黄昏的沿海公路","指定方向":"例如 画面左上方"};
const groups = car => [...new Set(lib.presets.filter(p=>p.car===car).map(p=>p.group))];

async function mount({document,fs,status,isBusy,getMode,prefs,delay,repeat,cancelRepeat}) {
  const repo=lib.repository(fs);
  let state=lib.empty(), storageError="", notice="", locked=false;
  try {
    const loaded=await repo.read();
    state=loaded.state;
    if (loaded.damaged) notice="已从上次有效的本地副本恢复。";
  } catch (err) { storageError=err.message || "暂时无法读写本地提示词。"; }

  const find=id=>document.getElementById(id);
  const dialog=find("promptDialog");
  let tab="presets", group=lib.presets[0].group, selected="";
  let completion=null, input, query="", param="", current, lastClick, deleting=false;
  let nav, grid, detail, note, search, active=false, small=false;
  try {
    const saved=JSON.parse(prefs.getItem(memoryKey));
    if (saved && lib.presets.some(p=>p.group===saved.group)) {
      group=saved.group;
      if (["stars","mine","presets"].includes(saved.tab)) tab=saved.tab;
      selected=saved.selected;
    }
  } catch (_) {}
  function remember() {
    try { prefs.setItem(memoryKey,JSON.stringify({group,tab,selected})); } catch (_) {}
  }
  function el(parent,tag,cls,text) {
    const node=document.createElement(tag);
    if (cls) node.className=cls;
    if (text) node.textContent=text;
    parent.appendChild(node);
    return node;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function message(text,error=false) {
    if (active && note) {
      note.textContent=text;
      note.className=error ? "plError" : "hint plNote";
    } else status(text,error);
  }
  function control(parent,label,action,cls="",menu=false) {
    const node=el(parent,menu ? "div" : "button",menu ? "plMenu "+cls : "small "+cls,label);
    node.setAttribute("aria-label",label);
    async function invoke() {
      if (isBusy() || locked) return;
      try { await action(); } catch (err) { message(err.message || "操作失败，请重试。",true); }
    }
    node.addEventListener("click",invoke);
    if (menu) {
      node.setAttribute("role","button");
      node.setAttribute("tabindex","0");
      node.addEventListener("keydown",event=>{
        if (event.key==="Enter" || event.key===" ") { event.preventDefault(); invoke(); }
      });
    }
    return node;
  }
  function field(parent,label,value,multi=false) {
    const node=el(parent,multi ? "sp-textarea" : "sp-textfield");
    node.setAttribute("placeholder",label);
    node.setAttribute("aria-label",label);
    node.value=value;
    return node;
  }
  async function persist(next) {
    if (storageError) throw Error(storageError);
    if (locked) throw Error("正在保存，请稍后重试。");
    locked=true;
    try { await repo.write(next); state=next; notice=""; }
    finally { locked=false; }
  }
  function close() { dialog.close("cancel"); }
  function insert(p,append) {
    const text=completion && completion.text===input.value
      ? lib.complete(completion,p,param)
      : lib.fill(String(input.value || ""),{...p,append},param);
    remember();
    dialog.close("apply");
    input.value=text;
    status(append ? "已追加提示词。" : "已填入提示词，可继续修改。");
  }
  function editor(draft) {
    clear(dialog);
    const body=el(dialog,"div",small ? "plForm plSmall" : "plForm");
    el(body,"div","plLabel","名称");
    const name=field(body,"取一个方便查找的名称",draft.name);
    el(body,"div","plLabel","提示词内容");
    const text=field(body,"提示词内容",draft.text,true);
    note=el(body,"div",storageError ? "plError" : "hint plNote",storageError || "保存在本机，可在「我的提示词」中管理。");
    const footer=el(body,"div","plActions");
    control(footer,"取消",()=>small ? close() : browse());
    control(footer,"保存",async()=>{
      const next=lib.save(state,{...draft,name:name.value,text:text.value});
      await persist(next);
      if (!active) return;
      if (small) { dialog.close("saved"); status("已保存到「我的提示词」。"); }
      else { selected=next.items[0].id; query=""; tab="mine"; remember(); browse(); }
    },"primary");
  }
  function preview() {
    clear(detail);
    const p=current;
    if (!p) {
      const actions=el(detail,"div","plActions");
      control(actions,"关闭",close);
      return;
    }
    const heading=el(detail,"div","plBar");
    el(heading,"div","plTitle",p.name);
    if (deleting) {
      control(heading,"取消",()=>{deleting=false;preview();});
      control(heading,"确认删除",async()=>{
        await persist(lib.remove(state,p.id));
        if (active) { deleting=false; populate(); }
      });
    } else {
      const starred=state.favorites.includes(p.id);
      control(heading,starred ? "取消收藏" : "收藏",async()=>{
        await persist(lib.star(state,p.id));
        if (!active) return;
        if (tab==="stars" && !query) populate();
        else preview();
      },"plMinor");
      if (p.mode) {
        control(heading,"编辑",()=>editor(p),"plMinor");
        control(heading,"删除",()=>{deleting=true;preview();},"plMinor");
      }
    }
    el(detail,"p","plPreview",p.text);
    const key=lib.parameters.exec(p.text);
    if (key) {
      const value=field(detail,examples[key[1]],param);
      value.addEventListener("input",()=>{param=value.value;});
    }
    const actions=el(detail,"div","plActions");
    control(actions,"取消",close);
    if (!p.append && !completion) control(actions,"追加",()=>insert(p,true));
    control(actions,p.append ? "追加指令" : "填入提示词",()=>insert(p,p.append),"primary");
  }
  function choose(p,node) {
    const now=Date.now();
    const double=lastClick && lastClick.id===p.id && now-lastClick.at<420;
    lastClick=double ? null : {id:p.id,at:now};
    if (double) return insert(p,p.append);
    if (selected!==p.id) param="";
    selected=p.id; current=p; deleting=false;
    for (const item of grid.children) item.className="small plTile";
    node.className="small plTile active";
    remember(); preview();
  }
  function populate() {
    clear(grid);
    lastClick=null; deleting=false;
    const searching=!!query.trim();
    const rows=searching ? [...lib.list(state,"mine","all",query),...lib.list(state,"presets","all",query)]
      : lib.list(state,tab,"all").filter(p=>tab!=="presets" || p.group===group);
    current=rows.find(p=>p.id===selected) || rows[0];
    if (!current || current.id!==selected) param="";
    selected=current ? current.id : "";
    note.className=storageError ? "plError" : "hint plNote";
    note.textContent=storageError || notice || (searching ? "搜索结果 · "+rows.length :
      tab==="presets" ? group+" · "+rows.length : (tab==="mine" ? "我的提示词" : "我的收藏")+" · "+rows.length);
    if (!rows.length) el(grid,"p","hint",searching ? "没有匹配的提示词，试试其他关键词。" :
      tab==="stars" ? "选择一条预设，点击预览旁的「收藏」。" : "在主面板输入提示词后，点击「保存」。");
    for (const p of rows) {
      const tile=control(grid,p.name,()=>choose(p,tile),"plTile"+(p===current ? " active" : ""));
      tile.setAttribute("title",p.name);
    }
    grid.scrollTop=0;
    preview();
  }
  function menu() {
    clear(nav);
    function link(label,key) {
      const chosen=tab===key && (tab!=="presets" || group===label);
      control(nav,label,()=>{
        tab=key;
        if (key==="presets") group=label;
        query=""; search.value=""; selected=""; param="";
        menu(); populate(); remember();
      },chosen && !query.trim() ? "plChosen" : "",true);
    }
    link("我的收藏","stars");
    link("我的提示词","mine");
    for (const car of [false,true]) {
      el(nav,"div","hint plSection",car ? "汽车商业精修" : "通用预设");
      for (const key of groups(car)) link(key,"presets");
    }
  }
  function browse() {
    clear(dialog);
    const layout=el(dialog,"div","plLayout");
    nav=el(layout,"div","plNav");
    const main=el(layout,"div","plContent");
    search=field(main,"搜索全部提示词或分类",query);
    search.addEventListener("input",()=>{query=search.value;menu();populate();});
    note=el(main,"div","hint plNote");
    grid=el(main,"div","plGrid");
    detail=el(main,"div","plDetail");
    menu(); populate();
  }
  async function open(id,save,match=null) {
    if (active) return;
    dismiss();
    stopWatching();
    completion=match;
    input=find(id);
    const text=String(input.value || "").trim();
    if (save && !text) throw Error("请先填写提示词。");
    small=save; active=true; query=""; param="";
    try {
      if (save) editor({name:text.slice(0,16),text,mode:getMode() || "all",append:false});
      else browse();
      await dialog.uxpShowModal({
        title:save ? "保存提示词" : "提示词库", resize:"none",
        size:save ? {width:448,height:310} : {width:640,height:488}
      });
    } finally {
      active=false; completion=null; note=null; clear(dialog);
    }
  }
  // Keep the suggestion list out of the scroll layout and out of the modal.
  const popup=find("promptSuggestions");
  let results=null, highlighted=-1, composing=null;
  let watch=null, compositionStarted=false;
  function stopWatching() {
    if (watch) cancelRepeat(watch.timer);
    watch=null;
    composing=null;
    compositionStarted=false;
  }
  function dismiss() {
    if (results) {
      results.field.setAttribute("aria-expanded","false");
      results.field.setAttribute("aria-activedescendant","");
    }
    results=null; highlighted=-1;
    popup.style.display="none";
    clear(popup);
  }
  function mark(index) {
    highlighted=index;
    for (let i=0;i<popup.children.length;i++) {
      const option=popup.children[i];
      option.className=i===index ? "plOption plHighlight" : "plOption";
      option.setAttribute("aria-selected",String(i===index));
    }
    results.field.setAttribute("aria-activedescendant","promptOption"+index);
  }
  function positionCaret(field,pos) {
    // Calling focus() here selects the entire draft in Photoshop.
    if (field.setSelectionRange) {
      try { field.setSelectionRange(pos,pos); } catch (_) {}
    }
  }
  function accept(index) {
    const match=results;
    dismiss();
    if (!match || locked || active || isBusy() || composing || match.field.value!==match.text || getMode()!==match.mode) return;
    const p=match.rows[index];
    if (!p) return;
    if (lib.parameters.test(p.text)) {
      selected=p.id; group=p.group || group; tab=p.mode ? "mine" : "presets";
      return open(match.id,false,match).catch(err=>message(err.message || "无法打开提示词库。",true));
    }
    const text=lib.complete(match,p);
    if (watch && watch.field===match.field) watch.value=text;
    match.field.value=text;
    positionCaret(match.field,match.start+p.text.length);
    status("已填入「"+p.name+"」。");
  }
  function showMatches(id) {
    dismiss();
    if (composing || isBusy() || active || locked) return;
    const field=find(id), mode=getMode();
    if (!mode || (id==="inpaintPrompt")!==(mode==="inpaint")) return;
    const text=String(field.value || "");
    // Spectrum can report an unavailable selection as -1 or a pair of zeros.
    let caret=text.length;
    try {
      const start=field.selectionStart, end=field.selectionEnd;
      if (Number.isInteger(start) && start>=0 && start<=text.length) {
        if (Number.isInteger(end) && end>=0 && end!==start) return;
        if (start>0) caret=start;
      }
    } catch (_) {}
    const match=lib.suggest(state,mode,text,caret);
    if (!match) return;
    const area=find("app").getBoundingClientRect(), box=field.getBoundingClientRect();
    const bottom=Number.isFinite(box.bottom) ? box.bottom : box.top+box.height;
    const below=(Number.isFinite(area.bottom) ? area.bottom : area.top+area.height)-bottom;
    const above=box.top-area.top;
    const up=below<match.rows.length*30+12 && above>below;
    const count=Math.min(match.rows.length,Math.floor(((up ? above : below)-12)/30));
    if (count<1 || box.width<80) return;
    match.rows=match.rows.slice(0,count);
    results={...match,field,id,mode,top:box.top,width:box.width,viewport:area.bottom};
    const menu=results;
    field.setAttribute("aria-expanded","true");
    popup.style.width=box.width+"px";
    popup.style.height=(count*30+8)+"px";
    popup.style.left=(box.left-area.left)+"px";
    popup.style.top=(up ? above-count*30-11 : bottom-area.top+3)+"px";
    match.rows.forEach((p,i)=>{
      const item=el(popup,"div","plOption");
      item.setAttribute("role","option");
      item.setAttribute("id","promptOption"+i);
      item.setAttribute("title",p.text);
      el(item,"span","plOptionName",p.name);
      const source=state.favorites.includes(p.id) ? "收藏" : p.mode ? "我的" : p.group;
      item.setAttribute("aria-label",p.name+"，"+source);
      if (box.width>=160) el(item,"span","plSource",source);
      item.addEventListener("mousedown",event=>event.preventDefault());
      item.addEventListener("click",()=>results===menu && accept(i));
    });
    popup.style.display="block";
  }
  // Some Spectrum text areas commit Return before keyup even when keydown
  // was cancelled. Only recognize one line break at the original caret.
  function insertedBreak(match) {
    const {field,text,end}=match;
    const value=field.value, extra=value.length-text.length;
    return (extra===1 || extra===2) && /^\r?\n$/.test(value.slice(end,end+extra)) &&
      value.slice(0,end)===text.slice(0,end) && value.slice(end+extra)===text.slice(end);
  }
  function commitKey(match) {
    if (results!==match || match.blurred || highlighted<0 || composing || active || locked || isBusy() || getMode()!==match.mode) return;
    if (insertedBreak(match)) match.field.value=match.text;
    return accept(highlighted);
  }
  function keys(field,event,up=false) {
    const match=results;
    if (!match || match.blurred || match.field!==field) return;
    const code=event.keyCode || event.which;
    if (composing || event.isComposing || code===229 || event.key==="Process" ||
        event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
      if (!up) dismiss();
      return;
    }
    const raw=event.key && event.key!=="Unidentified" ? event.key : event.code;
    const key=({27:"Escape",40:"ArrowDown",38:"ArrowUp",13:"Enter"})[code] ||
      ({Esc:"Escape",Down:"ArrowDown",Up:"ArrowUp",Return:"Enter",NumpadEnter:"Enter"})[raw] || raw;
    if (!key || key==="Unidentified") return;
    if (field.value!==match.text && !(key==="Enter" && insertedBreak(match))) return dismiss();
    if (up && (key==="ArrowDown" || key==="ArrowUp")) positionCaret(field,match.end);
    // Fall back to keyup for native controls that swallow keydown. A normal
    // down/up pair should advance exactly once, including on key repeat.
    if (up && match.down===key) { match.down=null; return; }
    if (!up) match.down=key;
    if (key==="Escape") dismiss();
    else if (key==="ArrowDown" || key==="ArrowUp") {
      const n=match.rows.length;
      mark(key==="ArrowDown" ? (highlighted+1)%n : highlighted<0 ? n-1 : (highlighted+n-1)%n);
    } else if (key==="Enter" && highlighted>=0) {
      event.preventDefault();
      if (up) return commitKey(match);
      // Let the native edit complete before applying a replacement. A new
      // draft, different mode or dismissed popup invalidates this callback.
      match.enter=true;
      return delay(()=>commitKey(match),0);
    } else {
      if (!up) dismiss();
      return;
    }
    event.preventDefault();
  }
  function toolbarIcon(bar,id,save) {
    const label=save ? "保存提示词" : "打开提示词库";
    const action=control(bar,label,()=>open(id,save),"",true);
    action.className="plIcon";
    action.textContent="";
    action.setAttribute("title",label);
    action.setAttribute("aria-haspopup","dialog");
    for (const tone of ["light","dark"]) {
      const img=el(action,"img","plGlyph plGlyph-"+tone);
      img.setAttribute("aria-hidden","true");
      img.setAttribute("alt","");
      img.src="icons/prompt-"+(save ? "save" : "book")+"-"+tone+".png";
    }
  }
  for (const id of ["prompt","inpaintPrompt"]) {
    const bar=el(find(id+"Library"),"div","plBar");
    el(bar,"span","plTitle",id==="prompt" ? "提示词" : "重绘提示词");
    toolbarIcon(bar,id,true);
    toolbarIcon(bar,id,false);
    const field=find(id);
    field.setAttribute("aria-autocomplete","list");
    field.setAttribute("aria-controls","promptSuggestions");
    field.setAttribute("aria-expanded","false");
    // Some native text areas commit paste/IME changes after the keyboard event.
    // Only observe the focused field. An unchanged value must not reopen a dismissed list.
    function refresh() {
      if (composing || active || locked || isBusy()) return;
      if (watch && watch.field===field) watch.value=field.value;
      const match=results;
      if (match && match.field===field && highlighted>=0 && insertedBreak(match)) {
        // A newline alone (paste, IME, normal editing) is never consent to
        // replace text. Wait briefly for an explicit, unmodified Enter key.
        if (!match.enter) delay(()=>{if(results===match && insertedBreak(match)) dismiss();},180);
        return;
      }
      try { showMatches(id); }
      catch (_) {
        dismiss();
        status("提示词联想暂不可用，请使用词库图标。",true);
      }
    }
    function observe() {
      if (watch && watch.field===field) return;
      stopWatching();
      watch={field,value:field.value,timer:repeat(()=>{
        if (watch && watch.field===field && field.value!==watch.value) refresh();
      },140)};
    }
    field.addEventListener("focus",observe);
    field.addEventListener("compositionstart",()=>{composing=field;compositionStarted=true;dismiss();});
    field.addEventListener("compositionend",()=>{
      if (composing!==field) return;
      composing=null;compositionStarted=false;refresh();
    });
    field.addEventListener("input",event=>{
      if (event && event.isComposing) { composing=field;dismiss();return; }
      if (!compositionStarted && composing===field) composing=null;
      if (event && event.inputType==="insertFromPaste") dismiss();
      refresh();
    });
    field.addEventListener("blur",()=>{
      if (watch && watch.field===field) stopWatching();
      if (composing===field) {composing=null;compositionStarted=false;}
      if (results && results.field===field) results.blurred=true;
      const previous=results;
      delay(()=>{ if (previous && results===previous) dismiss(); },160);
    });
    field.addEventListener("click",()=>{observe();dismiss();});
    field.addEventListener("keydown",event=>keys(field,event),true);
    field.addEventListener("keyup",event=>keys(field,event,true),true);
  }
  return {
    dismiss() { stopWatching();dismiss(); },
    layoutChanged() {
      if (!results) return;
      const box=results.field.getBoundingClientRect();
      const area=find("app").getBoundingClientRect();
      if (box.top!==results.top || box.width!==results.width || area.bottom!==results.viewport) dismiss();
    }
  };
}
module.exports={mount};
