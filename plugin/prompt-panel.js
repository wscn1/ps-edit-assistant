"use strict";
const lib = require("./prompt-library.js");
const memoryKey = "prompt-browser-v1";
const examples = {"目标颜色及漆面材质":"例如 深海蓝金属漆","目标场景":"例如 黄昏的沿海公路","指定方向":"例如 画面左上方"};
const groups = car => [...new Set(lib.presets.filter(p=>p.car===car).map(p=>p.group))];

async function mount({document,fs,status,isBusy,getMode,prefs}) {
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
  let input, query="", param="", current, lastClick, deleting=false;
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
    const text=lib.fill(String(input.value || ""),{...p,append},param);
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
    if (!p.append) control(actions,"追加",()=>insert(p,true));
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
  async function open(id,save) {
    if (active) return;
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
      active=false; note=null; clear(dialog);
    }
  }
  for (const id of ["prompt","inpaintPrompt"]) {
    const bar=el(find(id+"Library"),"div","plBar");
    el(bar,"span","plTitle",id==="prompt" ? "提示词" : "重绘提示词");
    control(bar,"保存",()=>open(id,true));
    control(bar,"词库",()=>open(id,false));
  }
  return {
    async fromResult(text,mode) {
      const existing=state.items.find(p=>p.text===text.trim() && p.mode===mode && !p.append);
      if (existing && state.favorites.includes(existing.id)) return message("该提示词已收藏。");
      const next=existing ? lib.star(state,existing.id) : lib.save(state,{name:text.trim().slice(0,16),text,mode,append:false});
      await persist(next);
      message("已收藏到我的提示词。");
    }
  };
}
module.exports={mount};
