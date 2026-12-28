"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const {verifyTarget}=require("../plugin/edit-core.js");
const source=fs.readFileSync(require.resolve("../plugin/main.js"),"utf8");

// Only the host, downloads and in-memory files are simulated. Exercise real
// batch continuation, card insertion and history checks between pastebacks.
function node(){
  return {
    value:"",style:{},children:[],addEventListener(){},setAttribute(name,v){this[name]=v;},
    getBoundingClientRect(){return {top:0,bottom:50};},
    appendChild(child){this.insertBefore(child,null);},
    insertBefore(child,before){
      if(before===child)return;
      if(child.parent)child.parent.children.splice(child.parent.children.indexOf(child),1);
      child.parent=this;
      this.children.splice(before?this.children.indexOf(before):this.children.length,0,child);
    },
    removeChild(child){this.children.splice(this.children.indexOf(child),1);},
    get firstChild(){return this.children[0];},
    get nextSibling(){return this.parent.children[this.parent.children.indexOf(this)+1];}
  };
}
async function panel(){
  const fields={},get=id=>fields[id]||(fields[id]=node());
  const doc={id:42,width:300,height:200,activeHistoryState:{id:4}};
  const task={taskId:"test-batch",appId:"img2img",label:"图生图",startedAt:Date.now(),completed:new Set(),entries:[],
    snapshot:{documentID:42,documentWidth:300,documentHeight:200,historyID:4}};
  const downloads=[],pastes=[];
  let interrupted=false;
  async function download(index){
    downloads.push(index);
    if(index===1 && !interrupted){interrupted=true;throw Error("mock disconnect");}
    return {type:"png",bytes:new Uint8Array([index+1])};
  }
  const folder={
    async createFile(name){
      const file={name,isFile:true,async write(data){this.bytes=new Uint8Array(data);},
        async getMetadata(){return {size:this.bytes.length};},async read(){return this.bytes;}};
      return file;
    }
  };
  const modules={
    uxp:{entrypoints:{setup(){}},storage:{formats:{binary:"binary"},
      localFileSystem:{getTemporaryFolder:async()=>folder}}},
    photoshop:{app:{documents:[doc],activeDocument:doc}},
    "./panel-ui.js":require("../plugin/panel-ui.js"),
    "./session-results.js":require("../plugin/session-results.js"),
    "./polling.js":require("../plugin/polling.js"),
    "./selection-edit.js":{async paste(file,snapshot){
      verifyTarget(doc,snapshot);
      pastes.push([file.bytes[0],snapshot.historyID]);
      doc.activeHistoryState.id++;
    }},
    "./preview.js":{thumbnail:bytes=>({width:1,height:1,bytes})},
    "./core.js":{encode:()=>""},
    "./runninghub.js":{APPS:{img2img:{}},key:()=>"test",async query(_key,_id,_app,_signal,receive,completed){
      for(let i=0;i<3;i++){
        if(completed.has(i))continue;
        await receive(await download(i),i,3);
        completed.add(i);
      }
      return {total:3};
    }}
  };
  const context=vm.createContext({
    require:id=>modules[id]||{},task,AbortController,document:{getElementById:get,createElement:node},
    setTimeout(fn,ms){if(!ms)fn();},clearTimeout(){}
  });
  vm.runInContext(source,context);
  await vm.runInContext('cleanup=mountResults();runninghubTask=task;',context);
  return {doc,task,downloads,pastes,
    resume:()=>context.resumeRunninghub().finally(()=>context.setBusy(false)),paste:i=>context.pastePending(task.entries[i]),
    order:()=>get("history").children.map(card=>card.firstChild.title.match(/(\d+) \/ 3/)[1])};
}

test("interrupted batch resumes in order, only first auto-pastes, later choices respect document history",async()=>{
  const p=await panel();
  await assert.rejects(p.resume(),/mock disconnect/);
  assert.deepEqual(p.order(),["1"]);
  assert.deepEqual(p.pastes,[]);
  assert.equal(p.task.entries[0].trash.disabled,true);
  await p.resume();
  assert.deepEqual(p.downloads,[0,1,1,2]);
  assert.deepEqual(p.order(),["1","2","3"]);
  assert.ok(p.task.entries.every(entry=>!entry.trash.disabled));
  assert.deepEqual(p.pastes,[[1,4]]);
  await p.paste(2);
  await p.paste(2);
  assert.deepEqual(p.pastes,[[1,4],[3,5]]);
  assert.equal(p.task.entries[1].snapshot.historyID,6);
  p.doc.activeHistoryState.id++; // An unrelated edit must invalidate the remaining result.
  await assert.rejects(p.paste(1),/原文档.*发生变化/);
  assert.deepEqual(p.pastes,[[1,4],[3,5]]);
  assert.deepEqual(p.downloads,[0,1,1,2]);
  assert.equal(p.task.entries[1].file.bytes[0],2);
});
