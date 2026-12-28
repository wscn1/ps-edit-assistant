"use strict";

const presets = require("./prompt-presets.js");
const modes = {edit:"编辑", generate:"生成", inpaint:"重绘", all:"通用"};
const parameters = /【(目标颜色及漆面材质|目标场景|指定方向)】/;
const empty = () => ({version:1, items:[], favorites:[]});
const valid = (x, limit) => typeof x === "string" && x.trim() && x.length <= limit;
const limit = 8 * 1024 * 1024;

function decode(raw) {
  if (typeof raw !== "string" || raw.length > limit) throw Error("请选择 8 MB 以内的提示词库文件。");
  const data = JSON.parse(raw.replace(/^\uFEFF/, ""));
  if (!data || data.version !== 1 || !Array.isArray(data.items) || !Array.isArray(data.favorites))
    throw Error("提示词库格式或版本不符。");
  const ids = new Set(presets.map(p => p.id));
  const items = data.items.map(p => {
    if (!p || !valid(p.id,100) || ids.has(p.id) || !valid(p.name,60) || !valid(p.text,20000) ||
        !Object.keys(modes).includes(p.mode) || typeof p.append !== "boolean") throw Error("请检查名称、内容、适用模式或重复编号。");
    ids.add(p.id);
    return {id:p.id, name:p.name.trim(), text:p.text.trim(), mode:p.mode, append:p.append};
  });
  if (data.favorites.some(id => !ids.has(id))) throw Error("收藏中有未知的提示词。");
  return {version:1, items, favorites:[...new Set(data.favorites)]};
}
function newId(items) {
  let n = Date.now();
  while (items.some(p => p.id === "u"+n)) n++;
  return "u"+n;
}
const same = (a,b) => a.mode === b.mode && a.text.trim() === b.text.trim() && a.append === b.append;
function save(state, draft) {
  if (!valid(draft.name,60) || !valid(draft.text,20000)) throw Error("请输入名称和内容，名称最多 60 字，内容最多 20000 字。");
  const item = {...draft, id:draft.id || newId(state.items)};
  const duplicate = state.items.find(p => p.id !== item.id && same(p,item));
  if (duplicate) throw Error("相同内容已保存为「"+duplicate.name+"」。");
  const items = [item,...state.items.filter(p => p.id !== item.id)];
  const favorites = draft.id ? state.favorites : [item.id,...state.favorites];
  return decode(JSON.stringify({...state,items,favorites}));
}
function remove(state,id) {
  return {...state, items:state.items.filter(p => p.id !== id), favorites:state.favorites.filter(x => x !== id)};
}
function star(state,id) {
  const favorites = state.favorites.includes(id) ? state.favorites.filter(x => x !== id) : [id,...state.favorites];
  return {...state,favorites};
}
function merge(state,raw) {
  const incoming = decode(raw);
  const items = state.items.slice(), translate = new Map();
  for (const p of incoming.items) {
    let local = items.find(q => same(q,p));
    if (!local) {
      local = {...p, id:items.some(q => q.id === p.id) ? newId(items) : p.id};
      items.push(local);
    }
    translate.set(p.id,local.id);
  }
  const favorites = [...new Set([...state.favorites,...incoming.favorites.map(id => translate.get(id) || id)])];
  return {...state,items,favorites};
}
function list(state,tab,mode,query="") {
  const index = new Map([...presets,...state.items].map(p => [p.id,p]));
  const rows = tab === "presets" ? presets : tab === "mine" ? state.items : state.favorites.map(id => index.get(id));
  const key = query.trim().toLowerCase().replace(/\s+/g,"");
  return rows.filter(p => (!p.mode || mode === "all" || p.mode === "all" || p.mode === mode) &&
    [p.name,p.text,p.group,p.car ? "汽车商业精修" : ""].join("").toLowerCase().replace(/\s+/g,"").includes(key));
}
// Match a short phrase at the caret, keeping both sides of the draft intact.
function suggest(state,mode,text,caret=text.length) {
  if (!mode || caret<2 || caret>text.length) return null;
  // Keep the search bounded while typing in a long draft. One extra
  // character tells us when the current phrase exceeds the name limit.
  const phrase=text.slice(Math.max(0,caret-61),caret).split(/[\n\r，。！？；、：,;!?:/]/).pop();
  const clean=s=>s.toLowerCase().replace(/\s+/g,"");
  const term=phrase.replace(/^\s+/,"");
  if (term.length<2) return null;
  const tokens=[term,term.split(/\s+/).pop()].filter((s,i,a)=>a.indexOf(s)===i && clean(s).length>=2 && s.length<=60);
  const favorites=new Set(state.favorites);
  const entries=[...state.items,...presets].filter(p=>!p.mode || p.mode==="all" || p.mode===mode);
  // Chinese phrases often have no separating space. Only an entire known
  // name can match an unseparated suffix; preserve the rest of the sentence.
  let suffix="";
  for (const {name} of entries) {
    if (name.length>=2 && name.length>suffix.length && name.length<term.length &&
        term.endsWith(name) && /[\u3400-\u9fff]/.test(name)) suffix=name;
  }
  if (suffix && !tokens.includes(suffix)) tokens.push(suffix);
  for (const token of tokens) {
    const key=clean(token);
    const matches=[];
    for (const p of entries) {
      const name=clean(p.name);
      let weight=name===key ? 100 : name.startsWith(key) ? 80 : name.includes(key) ? 60 : 0;
      if (!weight && p.group && clean(p.group).includes(key)) weight=30;
      if (!weight && clean(p.text).includes(key)) weight=20;
      if (!weight || p.text===token) continue;
      matches.push({p,weight:weight+(p.mode ? 12 : 0)+(favorites.has(p.id) ? 10 : 0)});
    }
    if (!matches.length) continue;
    matches.sort((a,b)=>b.weight-a.weight);
    const rows=[], seen=new Set();
    for (const {p} of matches) {
      if (seen.has(p.text)) continue;
      rows.push(p);
      seen.add(p.text);
      if (rows.length===4) break;
    }
    return {text,start:caret-token.length,end:caret,rows};
  }
  return null;
}
function complete(match,p,value) {
  const body=fill("",p,value);
  return match.text.slice(0,match.start)+body+match.text.slice(match.end);
}
function fill(current,p,value) {
  if (parameters.test(p.text) && !(value || "").trim()) throw Error("请填写模板参数。");
  const text = p.text.replace(parameters, () => (value || "").trim());
  if (!p.append || !current.trim()) return text;
  return current.includes(text) ? current : current.trimEnd()+"\n"+text;
}

// Alternate between two verified snapshots. A failed write never touches the last good copy.
function repository(fs) {
  const names = ["prompts.json","prompts.backup.json"];
  let folder, active = -1, revision = 0;
  async function read() {
    folder = await fs.getDataFolder();
    revision=0;
    active=-1;
    const entries = (await folder.getEntries()).filter(f => names.includes(f.name));
    let latest, damaged = false;
    for (const file of entries) {
      try {
        const raw = await file.read();
        const state = decode(raw), rev = JSON.parse(raw).revision;
        if (!Number.isSafeInteger(rev) || rev < 1) throw Error();
        if (rev > revision) { revision=rev; active=names.indexOf(file.name); latest=state; }
      } catch (_) { damaged=true; }
    }
    if (entries.length && !latest) throw Error("无法读取本地提示词库，已暂停写入以保护原文件。");
    return {state:latest || empty(),damaged};
  }
  async function write(state) {
    const raw = JSON.stringify({...state, revision:revision+1});
    decode(raw);
    const next = active === 0 ? 1 : 0;
    const file = await folder.createFile(names[next],{overwrite:true});
    await file.write(raw);
    if (await file.read() !== raw) throw Error("提示词库写入校验失败。");
    active=next;
    revision++;
  }
  return {read,write};
}

module.exports = {presets,modes,parameters,empty,decode,save,remove,star,merge,list,suggest,complete,fill,repository,limit};
