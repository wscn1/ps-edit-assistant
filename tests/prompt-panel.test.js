"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {mount}=require("../plugin/prompt-panel.js");
const lib=require("../plugin/prompt-library.js");

async function panel(width=220) {
  function node() {
    const events={};
    return {
      value:"",style:{},children:[],
      setAttribute(k,v){this[k]=v;},
      appendChild(child){this.children.push(child);},
      get firstChild(){return this.children[0];},
      removeChild(){this.children.shift();},
      addEventListener(k,fn){events[k]=fn;},
      send(k,event={}){return events[k](event);},
      getBoundingClientRect(){return {top:70,bottom:170,left:8,width};}
    };
  }
  const fields={},queue=[],timers=new Set();
  const get=id=>fields[id]||(fields[id]=node());
  get("app").getBoundingClientRect=()=>({top:0,bottom:480,left:0});
  const ui=await mount({
    document:{getElementById:get,createElement:node},
    fs:{getDataFolder:async()=>({getEntries:async()=>[]})},
    prefs:{getItem:()=>null,setItem(){assert.fail("Draft or suggestion was persisted");}},
    getMode:()=>"edit",isBusy:()=>false,status(){},
    delay:cb=>{queue.push(cb);},repeat:cb=>{timers.add(cb);return cb;},cancelRepeat:cb=>timers.delete(cb)
  });
  if(ui.account) await ui.account("test-user");
  const field=get("prompt"),popup=get("promptSuggestions");
  field.send("focus");
  function key(type,args){
    let prevented=false;
    field.send(type,{...args,preventDefault(){prevented=true;}});
    return prevented;
  }
  function type(text,caret=text.length,extra={}){
    field.value=text;
    field.selectionStart=field.selectionEnd=caret;
    field.send("input",extra);
  }
  return {field,popup,ui,type,down:args=>key("keydown",args),up:args=>key("keyup",args),
    flush(){while(queue.length)queue.shift()();},tick(){for(const cb of timers)cb();}};
}

test("unseparated Chinese completions use the longest full local name and preserve both sides",()=>{
  let state=lib.save(lib.empty(),{name:"磨皮",text:"较短",mode:"edit",append:false});
  state=lib.save(state,{name:"面部自然磨皮",text:"长名称",mode:"generate",append:false});
  const prefix="保留纹理".repeat(30)+"面部",text=prefix+"自然磨皮，保留光影";
  const match=lib.suggest(state,"edit",text,prefix.length+4);
  assert.equal(match.start,prefix.length);
  assert.equal(match.rows[0].name,"自然磨皮");
  assert.equal(lib.complete(match,match.rows[0]),prefix+match.rows[0].text+"，保留光影");
  assert.equal(lib.suggest(state,"edit","请帮我自然磨"),null);
});

test("native arrow pairs advance once, keyup alone can select, and Escape cancels",async()=>{
  const {field,popup,type,down,up}=await panel();
  type("车漆");
  assert.ok(down({code:"ArrowDown"}));
  up({key:"Down"});
  assert.equal(field["aria-activedescendant"],"promptOption0");
  up({which:40});
  assert.equal(field["aria-activedescendant"],"promptOption1");
  down({key:"Unidentified"});up({key:"Up"});
  assert.equal(field["aria-activedescendant"],"promptOption0");
  up({key:"Esc"});
  assert.equal(field.value,"车漆");
  assert.equal(popup.style.display,"none");
});

test("native keyup-only Return replaces the selected term even after a CRLF at the caret",async()=>{
  const {field,popup,type,up,flush,tick}=await panel();
  const prefix="车身，",suffix="。保留光影",term="锁定轮毂";
  const end=prefix.length+term.length;
  type(prefix+term+suffix,end);
  field.setSelectionRange=(start,finish)=>{field.selectionStart=start;field.selectionEnd=finish;};
  field.selectionStart=field.selectionEnd=field.value.length;
  up({keyCode:40});
  assert.equal(field.selectionStart,end);
  type(prefix+term+"\r\n"+suffix,end+2);
  assert.ok(up({code:"NumpadEnter"}));
  flush();tick();
  assert.match(field.value,/^车身，不改变轮毂样式.*。保留光影$/);
  assert.equal(popup.style.display,"none");
});

test("native Return ignored preventDefault, or an edit arrived before the queued acceptance",async()=>{
  const {field,type,down,up,flush,tick}=await panel();
  type("自然磨皮");
  down({key:"ArrowDown"});up({key:"ArrowDown"});
  assert.ok(down({key:"Enter"}));
  field.value+="\n";tick();up({key:"Enter"});flush();
  assert.match(field.value,/毛孔/);
  assert.doesNotMatch(field.value,/\n/);
  type("自然磨皮");down({key:"ArrowDown"});down({key:"Enter"});
  type("自然磨皮\n手动输入");flush();
  assert.equal(field.value,"自然磨皮\n手动输入");
});

test("plain Return, modified Return and a pasted newline retain the draft",async()=>{
  const {field,type,down,up,flush}=await panel();
  type("自然磨皮");
  assert.equal(down({key:"Enter"}),false);
  type("自然磨皮\n");up({key:"Enter"});flush();
  assert.equal(field.value,"自然磨皮\n");
  for(const mod of ["shiftKey","ctrlKey","altKey","metaKey"]){
    type("自然磨皮");down({key:"Down"});
    assert.equal(down({key:"Enter",[mod]:true}),false);
    type("自然磨皮\n");up({key:"Enter"});flush();
    assert.equal(field.value,"自然磨皮\n");
  }
  type("自然磨皮");down({key:"Down"});type("自然磨皮\n",5,{inputType:"insertFromPaste"});
  up({key:"Enter"});flush();
  assert.equal(field.value,"自然磨皮\n");
});

test("IME final input may come before compositionend and cannot confirm an old option",async()=>{
  const {field,popup,type,down,up,flush,tick}=await panel();
  type("车漆");down({key:"Down"});
  field.send("compositionstart");
  type("自然磨皮",4,{isComposing:false});tick();
  assert.equal(popup.style.display,"none");
  assert.equal(down({key:"Enter",keyCode:229}),false);
  field.send("compositionend");up({key:"Enter"});flush();
  assert.equal(field.value,"自然磨皮");
  assert.equal(popup.style.display,"block");
  down({key:"Down"});
  assert.equal(down({key:"Enter",isComposing:true}),false);
  up({key:"Enter"});flush();
  assert.equal(field.value,"自然磨皮");
});

test("blur or panel dismissal cancels deferred acceptance, narrow mouse clicks still work",async()=>{
  const {field,popup,ui,type,down,flush}=await panel(125);
  type("车漆");
  const stale=popup.firstChild;
  down({key:"Down"});down({key:"Enter"});
  field.send("blur");flush();
  assert.equal(field.value,"车漆");
  field.send("focus");type("自然磨皮");
  down({key:"Down"});down({key:"Enter"});ui.dismiss();flush();
  assert.equal(field.value,"自然磨皮");
  type("自然磨皮");stale.send("click");
  assert.equal(field.value,"自然磨皮");
  assert.equal(popup.style.width,"125px");
  assert.match(popup.firstChild["aria-label"],/自然磨皮，人像精修/);
  assert.equal(popup.firstChild.children.length,1);
  popup.firstChild.send("click");
  assert.match(field.value,/毛孔/);
});
