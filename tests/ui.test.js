const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const core = require("../plugin/core.js");
const config = require("../plugin/config.js");
const html = fs.readFileSync(require.resolve("../plugin/index.html"),"utf8");
function fixture({preferences=new Map(),failShow=false,platform="win32"}={}) {
  function node(){return{value:"",style:{},textContent:"",listeners:{},children:[],classList:{add(){},remove(){}},getBoundingClientRect(){return{left:0,top:0,right:200,bottom:200,width:200,height:200};},setAttribute(k,v){this[k]=v;},addEventListener(k,v){const prev=this.listeners[k];this.listeners[k]=prev ? async e=>{const a=prev(e);const b=v(e);await a;return b;} : v;},appendChild(c){c.parentNode=this;c.parent=this;this.children.push(c);},removeChild(c){this.children=this.children.filter(x=>x!==c);},insertBefore(c,before){if(c.parent)c.parent.removeChild(c);const at=before?this.children.indexOf(before):this.children.length;c.parent=this;this.children.splice(at<0?this.children.length:at,0,c);},get nextSibling(){return this.parent?this.parent.children[this.parent.children.indexOf(this)+1]||null:null;},get firstChild(){return this.children[0]||null;}};}
  const nodes={}; for(const [,id] of html.matchAll(/id="([^"]+)"/g)) nodes[id]=node();
  const dialog=nodes.promptDialog;
  dialog.uxpShowModal=options=>{
    if(failShow){failShow=false;throw Error("disabled");}
    dialog.open=true;dialog.options=options;
    return new Promise(resolve=>{dialog.close=value=>{dialog.open=false;resolve(value);};});
  };
  const windowListeners={},timers=new Map();
  nodes.detail.value=35;nodes.blendPercent.value=20;nodes.advancedBlendPercent.value=20;nodes.inpaintDenoise.value=.4;nodes.img2imgDenoise.value=.67;nodes.inpaintBrush.value=15;nodes.inpaintUseLora.checked=true;
  let crownDrawn=false,updateChecks=0;
  nodes.advancedCrown.getContext=()=>({scale(){},beginPath(){},moveTo(){},lineTo(){},closePath(){},fill(){crownDrawn=true;},fillRect(){}});
  let batchCount=1,rhSubmitCount=0,rhOptions;let setup,request,count=0,submitCount=0,queryCount=0,failQuery=false,pasted=0,advancedSubmitted=null,holdQuery=null;const captures=[],pastePercents=[],events=[];
  const files=[],saved=[],uploads=[],secrets=new Map([["ark-api-key","key"],["cv-upscale-api-key","key"],["runninghub-api-key","key"]]);let clip={"text/plain":"text"},nativePasteBytes=null;
  const psDoc={id:1,width:100,height:100,activeHistoryState:{id:1},selection:{bounds:null}};
  const promptFiles=new Map();
  const pickerCalls=[];
  const modules={
    os:{platform:()=>platform},
    uxp:{storage:{formats:{binary:"binary"},localFileSystem:{async getDataFolder(){return {
      async getEntries(){return [...promptFiles.values()];},
      async createFile(name){const file={name,async write(raw){this.raw=raw;},async read(){return this.raw;}};promptFiles.set(name,file);return file;}
    };},async getFileForOpening(options){pickerCalls.push(options);return options && options.allowMultiple ? uploads : uploads[0];},async getTemporaryFolder(){return{async createFile(name){const f={name,async write(bytes){this.bytes=new Uint8Array(bytes);},async read(){return this.bytes;},async delete(){this.deleted=true;}};files.push(f);return f;}};},async getFileForSaving(){return{async write(bytes){saved.push(bytes);}};}},secureStorage:{async getItem(name){if(!secrets.has(name))throw new Error("missing");return new Uint8Array(Array.from(secrets.get(name)).map(c=>c.charCodeAt(0)));},async setItem(name,value){secrets.set(name,value);},async removeItem(name){secrets.delete(name);}}},entrypoints:{setup(v){setup=v;}},shell:{async openExternal(){return "";}}},
    "./prompt-panel.js":require("../plugin/prompt-panel.js"),
    photoshop:{app:{documents:[psDoc],activeDocument:psDoc}},"./core.js":{...core,async generate(key,body){assert.equal(key,"key");request=body;return {bytes:new Uint8Array([++count]),type:"png",size:"2048x2048"};}},
    "./polling.js":require("../plugin/polling.js"),"./config.js":config,"./updates.js":{async checkLatest(){updateChecks++;return {available:true,version:"0.8.6",url:"https://github.com/wscn1/ps-edit-assistant/releases/tag/v0.8.6"};}},"./manifest.json":require("../plugin/manifest.json"),"./edit-core.js":{...require("../plugin/edit-core.js"),verifyTarget(){}},"./selection-edit.js":{async capture(percent){captures.push(percent);return{documentID:1,width:100,height:100,percent,historyID:psDoc.activeHistoryState.id,bounds:psDoc.selection.bounds||{left:0,top:0,right:100,bottom:100},image:"data:image/jpeg;base64,/9j/"};},async paste(_file,snapshot){events.push("paste");pasted++;pastePercents.push(snapshot.percent);}},
    "./preview.js":{thumbnail(bytes){return {bytes:new Uint8Array([137,80,78,71,...bytes]),width:100,height:80};}},"./clipboard.js":require("../plugin/clipboard.js"),"./lora.js":require("../plugin/lora.js"),"./mask-editor.js":{point:require("../plugin/mask-editor.js").point,encode(){return new Uint8Array([137,80,78,71,13,10,26,10]);}},"./image-files.js":{INPUT_EXTENSIONS:["png","jpg","jpeg","webp","bmp","gif","tif","tiff","heic","heif"],async readInput(file){return new Uint8Array(await file.read());},async jpeg(file){events.push("preview");return "preview-"+file.bytes[0];},async pasteClipboard(){if(!nativePasteBytes)throw new Error("no image");return{async read(){return nativePasteBytes;},async delete(){}};}},"./upscale.js":{body(image,resolution,scale){return{image,resolution,scale};},async submit(key,body){submitCount++;request=body;return"task-1";},async query(){queryCount++;if(holdQuery)return await holdQuery.promise;if(failQuery){failQuery=false;throw new Error("offline");}return{bytes:new Uint8Array([99]),type:"png"};}},
    "./runninghub.js":{APPS:require("../plugin/runninghub.js").APPS,app(id){return this.APPS[id];},key(value){return value;},async upload(_key,bytes,type){assert.ok(bytes.length);assert.ok(type);return"openapi/input.png";},async submit(_key,id,name,options){rhSubmitCount++;rhOptions=options;batchCount=id==="img2img"?options.amount:1;advancedSubmitted=id;assert.equal(name,"openapi/input.png");return"rh-task-1";},async query(_key,_task,_app,_signal,receive,completed){for(let i=0;i<batchCount;i++){if(completed.has(i))continue;await receive({bytes:new Uint8Array([98+i]),type:"png"},i,batchCount);completed.add(i);}return {count:batchCount};}}
  };

  vm.runInNewContext(fs.readFileSync(require.resolve("../plugin/main.js"),"utf8"),{AbortController,require(n){assert.ok(modules[n],n);return modules[n];},window:{addEventListener(k,fn){windowListeners[k]=fn;},localStorage:{getItem(key){return preferences.get(key)||null;},setItem(key,value){preferences.set(key,value);}}},navigator:{clipboard:{async read(){if(clip instanceof Error)throw clip;return clip;}}},document:{getElementById(id){assert.ok(nodes[id],"missing "+id);return nodes[id];},createElement:node},setInterval(fn){timers.set(fn,fn);return fn;},clearInterval(id){timers.delete(id); },setTimeout(fn){fn();},clearTimeout(){}});
  return{timers,pickerCalls,rhSubmitCount:()=>rhSubmitCount,rhOptions:()=>rhOptions,nodes,windowListeners,files,saved,uploads,captures,pastePercents,events,crownDrawn:()=>crownDrawn,updateChecks:()=>updateChecks,select(bounds={left:0,top:0,right:100,bottom:100}){psDoc.selection.bounds=bounds;},changeSelection(bounds){psDoc.selection.bounds=bounds;psDoc.activeHistoryState={id:psDoc.activeHistoryState.id+1};},setClip(v){clip=v;},setNativePaste(bytes){nativePasteBytes=bytes;},show:()=>setup.panels.arkCanvas.show(),request:()=>request,advancedSubmitted:()=>advancedSubmitted,counts:()=>({submitCount,queryCount,pasted}),secrets,hold(){let resolve;const promise=new Promise(r=>resolve=r);holdQuery={promise,resolve};},release(){holdQuery.resolve(null);holdQuery=null;},fail(){failQuery=true;}};
}
async function gen(f){f.nodes.modeGenerate.listeners.click();f.nodes.prompt.value="test";await f.nodes.run.listeners.click();}
function action(card,name){return card.children.flatMap(c=>c.children||[]).find(c=>c.textContent===name).listeners.click();}
test("five quick version activations reveal the release update",async()=>{
 const f=fixture();await f.show();
 for(let i=0;i<4;i++)f.nodes.versionTrigger.listeners.click();
 assert.equal(f.updateChecks(),0);
 f.nodes.versionTrigger.listeners.click();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(f.updateChecks(),1);
 assert.equal(f.nodes.updateMessage.textContent,"发现新版 0.8.6");
 assert.equal(f.nodes.updatePanel.style.display,"flex");
});
test("history prepends results, old save uses old bytes, panel reopen preserves session, new runtime clears",async()=>{
 const f=fixture();await f.show();assert.equal(f.nodes.apiKey.value,"key");assert.equal(f.nodes.run.textContent,"开始图像编辑");
 await gen(f);assert.equal(f.request().model,config.MODEL);assert.equal(f.request().size,"2K");assert.equal(f.request().watermark,false);await gen(f);
 const cards=f.nodes.history.children;assert.equal(cards.length,2);assert.match(cards[0].children[0].textContent,/耗时 [0-9.]+ 秒/);assert.ok(!cards[0].children[0].textContent.includes("#"));
 await action(cards[1],"保存");assert.equal(f.saved[0][0],1);
 await f.show();assert.equal(cards.length,2);const fresh=fixture();await fresh.show();assert.equal(fresh.nodes.history.children.length,0);
});
test("result upscale adds a new result, uses 8K and default detail35 without replacing source",async()=>{
 const f=fixture();await f.show();await gen(f);f.nodes.res8k.listeners.click();await action(f.nodes.history.children[0],"超清");
 assert.equal(f.request().resolution,"8k");assert.equal(f.request().scale,35);assert.equal(f.nodes.history.children.length,2);assert.equal(f.files[0].bytes[0],1);
 assert.equal(f.counts().submitCount,1);assert.equal(f.counts().pasted,0);
});
test("interrupted query resumes the same task without resubmission",async()=>{
 const f=fixture();await f.show();await gen(f);f.fail();await action(f.nodes.history.children[0],"超清");assert.equal(f.nodes.resumeUpscale.style.display,"block");
 await f.nodes.resumeUpscale.listeners.click();assert.equal(f.counts().submitCount,1);assert.equal(f.counts().queryCount,2);assert.equal(f.nodes.history.children.length,2);
});
test("polling can be paused without losing the task ID and resumed without a second submission",async()=>{
 const f=fixture();await f.show();await gen(f);f.hold();
 const pending=action(f.nodes.history.children[0],"超清");
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(f.nodes.discardUpscale.disabled,false);
 f.nodes.discardUpscale.listeners.click();f.release();await pending;
 assert.equal(f.nodes.resumeUpscale.style.display,"block");assert.equal(f.counts().submitCount,1);
 await f.nodes.resumeUpscale.listeners.click();assert.equal(f.counts().submitCount,1);assert.equal(f.nodes.history.children.length,2);
});
test("saving cleared credential field removes the old secret",async()=>{
 const f=fixture();await f.show();f.nodes.rhKey.value="";
 await f.nodes.saveKey.listeners.click();
 assert.equal(f.secrets.has("runninghub-api-key"),false);
 assert.equal(f.secrets.get("ark-api-key"),"key");
});
test("selection upscale does not require prompt and automatically pastes its result",async()=>{
 const f=fixture();await f.show();await f.nodes.useSelection.listeners.click();f.nodes.modeUpscale.listeners.click();assert.equal(f.nodes.promptArea.style.display,"none");await f.nodes.run.listeners.click();assert.equal(f.counts().pasted,1);assert.equal(f.counts().submitCount,1);
});
test("stale model and size overrides cannot affect fixed configuration",()=>{
 const input=config.fixedInput({model:"ep-old",family:"4.0",size:"4K",prompt:"test"});assert.equal(input.model,config.MODEL);assert.equal(input.family,"5.5");assert.equal(input.size,"2K");
});

function upload(f,n){f.uploads.length=0;f.uploads.push({name:n,async getMetadata(){return{size:3};},async read(){return new Uint8Array([255,216,255]);}});}
test("Windows starts both upload pickers with one image filter and preserves single-format choices",async()=>{
 const f=fixture();await f.show();
 upload(f,"photo.JPG");
 f.uploads.push({name:"art.png",async read(){return new Uint8Array([137,80,78,71,13,10,26,10]);}});
 await f.nodes.addReference.listeners.click();
 assert.equal(f.nodes.references.children.length,2);
 f.nodes.advancedToggle.listeners.click();f.nodes.advancedList.children[0].listeners.click();
 await f.nodes.advancedUpload.listeners.click();
 assert.equal(f.nodes.advancedSourceName.textContent,"photo.JPG");
 assert.deepEqual(f.pickerCalls.map(x=>x.allowMultiple),[true,false]);
 const extensions=["png","jpg","jpeg","webp","bmp","gif","tif","tiff","heic","heif"];
 for(const {types} of f.pickerCalls){
   assert.deepEqual(Array.from(types).slice(1),extensions);
   assert.equal("*."+types[0],extensions.map(ext=>"*."+ext).join(";"));
 }
 f.uploads.length=0;
 await f.nodes.advancedUpload.listeners.click();
 assert.equal(f.nodes.advancedSourceName.textContent,"photo.JPG");
});
test("macOS receives only native image extensions and cancelled selection leaves references unchanged",async()=>{
 const f=fixture({platform:"darwin"});await f.show();
 await f.nodes.addReference.listeners.click();
 assert.deepEqual(Array.from(f.pickerCalls[0].types),["png","jpg","jpeg","webp","bmp","gif","tif","tiff","heic","heif"]);
 assert.equal(f.nodes.references.children.length,0);
 assert.equal(f.request(),undefined);
});
test("selection stays image1, uploads follow it, all edit references go to API in UI order",async()=>{
 const f=fixture();await f.show();upload(f,"car.jpg");await f.nodes.addReference.listeners.click();await f.nodes.useSelection.listeners.click();
 assert.equal(f.nodes.references.children.length,2);assert.match(f.nodes.references.children[0].children[2].children[0].textContent,/图1.*选区/);
 f.nodes.prompt.value="保持图1背景，参考图2车辆";await f.nodes.run.listeners.click();assert.equal(f.request().image.length,2);assert.match(f.request().prompt,/图2/);assert.equal(f.counts().pasted,1);
});
test("upload-only edit and upload upscale require no selection and do not auto-paste",async()=>{
 const f=fixture();await f.show();upload(f,"car.jpg");await f.nodes.addReference.listeners.click();f.nodes.prompt.value="修复";await f.nodes.run.listeners.click();assert.equal(f.counts().pasted,0);
 f.nodes.modeUpscale.listeners.click();await f.nodes.run.listeners.click();assert.equal(f.counts().submitCount,1);assert.equal(f.counts().pasted,0);
});
test("a failed image in a multi-file upload does not leave a partial reference list",async()=>{
 const f=fixture();await f.show();
 f.uploads.push({name:"valid.jpg",async read(){return new Uint8Array([255,216,255]);}});
 f.uploads.push({name:"broken.webp",async read(){throw new Error("bad image");}});
 await f.nodes.addReference.listeners.click();
 assert.equal(f.nodes.references.children.length,0);
 assert.match(f.nodes.status.textContent,/bad image/);
});
test("upscale target stays in a compact row and switches by image label or keyboard",async()=>{
 const f=fixture();await f.show();upload(f,"first.jpg");await f.nodes.addReference.listeners.click();upload(f,"second.jpg");await f.nodes.addReference.listeners.click();
 f.nodes.modeUpscale.listeners.click();
 const rows=f.nodes.references.children;
 assert.equal(rows[0].children.length,3);assert.equal(rows[0].children[1]["aria-pressed"],"true");
 assert.equal(rows[1].children[1]["aria-pressed"],"false");
 assert.match(rows[0].children[1].children[1].textContent,/first.jpg/);
 rows[1].children[1].listeners.keydown({key:"Enter",preventDefault(){}});
 assert.equal(f.nodes.references.children[1].children[1]["aria-pressed"],"true");
 assert.equal(f.nodes.references.children[0].children[1]["aria-pressed"],"false");
 await f.nodes.references.children[1].children[2].listeners.click();
 assert.equal(f.nodes.references.children.length,1);
 assert.equal(f.nodes.references.children[0].children[1]["aria-pressed"],"true");
});
test("advanced entry draws the crown and opens with keyboard",async()=>{
 const f=fixture();await f.show();assert.equal(f.crownDrawn(),true);
 assert.match(html,/id="advancedToggle"[^>]*role="button"/);
 assert.doesNotMatch(html,/icons\/crown\.svg/);
 f.nodes.advancedToggle.listeners.keydown({key:" ",preventDefault(){}});
 assert.equal(f.nodes.advancedPanel.style.display,"block");
});
test("LoRA keeps a native checkbox with an external aligned label",async()=>{
 const f=fixture();await f.show();
 assert.match(html,/<sp-checkbox id="inpaintUseLora" checked aria-label="使用 LoRA"><\/sp-checkbox><span id="loraToggleLabel"/);
 assert.equal(f.nodes.inpaintUseLora.checked,true);
 f.nodes.loraToggleLabel.listeners.click();
 assert.equal(f.nodes.inpaintUseLora.checked,false);
});
test("generation uses selection and uploads as references without auto-paste",async()=>{
 const f=fixture();await f.show();await f.nodes.useSelection.listeners.click();upload(f,"style.jpg");await f.nodes.addReference.listeners.click();await gen(f);assert.equal(f.request().image.length,2);assert.equal(f.counts().pasted,0);
});
test("transparent background is available in edit and generate, including selection edits",async()=>{
 const f=fixture();await f.show();assert.equal(f.nodes.backgroundOptions.style.display,"block");
 f.nodes.transparent.checked=true;await f.nodes.useSelection.listeners.click();f.nodes.prompt.value="保留车辆主体";await f.nodes.run.listeners.click();
 assert.equal(f.request().background,"transparent");assert.equal(f.request().output_format,"png");assert.equal(f.counts().pasted,1);
 f.nodes.modeGenerate.listeners.click();assert.equal(f.nodes.backgroundOptions.style.display,"block");
 await f.nodes.run.listeners.click();assert.equal(f.request().background,"transparent");
 f.nodes.modeUpscale.listeners.click();assert.equal(f.nodes.backgroundOptions.style.display,"none");
 const uploadOnly=fixture();await uploadOnly.show();upload(uploadOnly,"subject.jpg");await uploadOnly.nodes.addReference.listeners.click();
 uploadOnly.nodes.transparent.checked=true;uploadOnly.nodes.prompt.value="保留主体";await uploadOnly.nodes.run.listeners.click();
 assert.equal(uploadOnly.request().background,"transparent");assert.equal(uploadOnly.counts().pasted,0);
});
test("Ctrl+V image adds reference; text does not disable input or intercept native paste",async()=>{
 const f=fixture();await f.show();f.setClip({"image/png":new Uint8Array([137,80,78,71,13,10,26,10])});await f.nodes.prompt.listeners.keydown({ctrlKey:true,key:"v"});assert.equal(f.nodes.references.children.length,1);
 f.setClip({"text/plain":"native text"});await f.nodes.prompt.listeners.keydown({ctrlKey:true,key:"v",preventDefault(){throw new Error("must not intercept");}});assert.equal(f.nodes.references.children.length,1);assert.equal(f.nodes.prompt.disabled,false);
});
test("paste event imports an image file and prevents image bytes entering the prompt",async()=>{
 const f=fixture();await f.show();let prevented=false;
 const bytes=new Uint8Array([137,80,78,71,13,10,26,10]);
 await f.nodes.prompt.listeners.paste({clipboardData:{types:["image/png"],items:[{kind:"file",type:"image/png",getAsFile(){return{type:"image/png",async arrayBuffer(){return bytes.buffer;}};}}]},preventDefault(){prevented=true;}});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(prevented,true);assert.equal(f.nodes.references.children.length,1);assert.equal(f.nodes.prompt.value,"");
});
test("Ctrl+V falls back to Photoshop native bitmap paste when Clipboard.read throws",async()=>{
 const f=fixture();await f.show();f.setClip(new Error("Clipboard API unavailable"));
 f.setNativePaste(new Uint8Array([137,80,78,71,13,10,26,10]));
 await f.nodes.prompt.listeners.keydown({ctrlKey:true,key:"v"});
 assert.equal(f.nodes.references.children.length,1);
});

test("deleting a result removes its file and only that card; deleting last restores empty state",async()=>{
 const f=fixture();await f.show();await gen(f);await gen(f);
 const older=f.nodes.history.children[1];await action(older,"删除");assert.equal(f.files[0].deleted,true);assert.equal(f.nodes.history.children.length,1);
 await action(f.nodes.history.children[0],"保存");assert.equal(f.saved[0][0],2);
 await action(f.nodes.history.children[0],"删除");assert.equal(f.nodes.history.children.length,0);assert.equal(f.nodes.empty.style.display,"block");
});
test("result stores user prompt and can reuse it without copying service instructions",async()=>{
 const f=fixture();await f.show();await gen(f);const card=f.nodes.history.children[0];
 assert.equal(card.children[1].textContent,"test");f.nodes.prompt.value="changed";
 await card.children[2].listeners.click();assert.equal(f.nodes.prompt.value,"test");assert.equal(f.nodes.modeGenerate["aria-pressed"],"true");
});
test("selection reference can move after upload; prompt target follows its visible number",async()=>{
 const f=fixture();await f.show();upload(f,"car.jpg");await f.nodes.addReference.listeners.click();await f.nodes.useSelection.listeners.click();
 const handle=f.nodes.references.children[0].children[0];handle.listeners.keydown({key:"ArrowDown",preventDefault(){}});
 assert.match(f.nodes.references.children[1].children[2].children[0].textContent,/图2.*选区/);
 f.nodes.prompt.value="按图2修复";await f.nodes.run.listeners.click();
 assert.match(f.request().prompt,/图2是需要编辑的选区/);assert.equal(f.request().watermark,false);assert.equal(f.counts().pasted,1);
});
test("long press on handle moves reference to the hovered row",async()=>{
 const f=fixture();await f.show();upload(f,"car.jpg");await f.nodes.addReference.listeners.click();await f.nodes.useSelection.listeners.click();
 const rows=f.nodes.references.children;rows[0].getBoundingClientRect=()=>({top:0,bottom:20});rows[1].getBoundingClientRect=()=>({top:20,bottom:40});
 const handle=rows[0].children[0];handle.listeners.pointerdown({pointerId:1});handle.listeners.pointermove({clientY:30});handle.listeners.pointerup({clientY:30});
 assert.match(f.nodes.references.children[1].children[2].children[0].textContent,/图2.*选区/);
});
test("empty references automatically use selection in every mode without persisting stale reference",async()=>{
 for(const mode of ["modeEdit","modeGenerate","modeUpscale"]){
  const f=fixture();await f.show();f.select();f.nodes[mode].listeners.click();f.nodes.prompt.value="test";await f.nodes.run.listeners.click();
  assert.equal(f.nodes.history.children.length,1);assert.equal(f.nodes.references.children.length,0);
  assert.equal(f.counts().pasted,mode==="modeGenerate"?0:1);
  if(mode!=="modeUpscale")assert.equal(f.request().image,"data:image/jpeg;base64,/9j/");
  await f.nodes.run.listeners.click();assert.equal(f.nodes.history.children.length,2);
 }
});
test("existing upload is not replaced by an active canvas selection",async()=>{
 const f=fixture();await f.show();f.select();upload(f,"car.jpg");await f.nodes.addReference.listeners.click();f.nodes.prompt.value="test";await f.nodes.run.listeners.click();
 assert.equal(f.nodes.references.children.length,1);assert.equal(f.counts().pasted,0);
});
test("selection reference and inpaint preview reuse captured JPEG without reopening Photoshop",async()=>{
 const f=fixture();await f.show();await f.nodes.useSelection.listeners.click();
 assert.equal(f.nodes.references.children.length,1);
 assert.equal(f.events.filter(event=>event==="preview").length,0);
 f.nodes.advancedToggle.listeners.click();f.nodes.advancedList.children.find(b=>b.appId==="inpaint").listeners.click();
 await f.nodes.advancedSelection.listeners.click();
 assert.equal(f.events.filter(event=>event==="preview").length,0);
 assert.match(f.nodes.advancedSourcePreview.src,/^data:image\/jpeg;base64,/);
});
test("Kandinsky stays in the optional advanced area and selection results paste back independently",async()=>{
 const f=fixture();await f.show();
 f.nodes.advancedToggle.listeners.click();
 assert.equal(f.nodes.advancedPanel.style.display,"block");
 assert.equal(f.nodes.standardPanel.style.display,"none");
 f.nodes.advancedList.children[0].listeners.click();
 assert.equal(f.nodes.advancedWork.style.display,"block");
 f.nodes.advancedBlendPercent.value=45;
 await f.nodes.advancedSelection.listeners.click();
 await f.nodes.advancedRun.listeners.click();
 assert.equal(f.nodes.history.children.length,1);
 assert.match(f.nodes.history.children[0].children[0].textContent,/Kandinsky 放大降噪/);
 assert.equal(f.counts().pasted,1);
 assert.deepEqual(f.captures,[45]);assert.deepEqual(f.pastePercents,[45]);
 f.nodes.advancedBack.listeners.click();
 assert.equal(f.nodes.standardPanel.style.display,"block");
 assert.equal(f.nodes.modeEdit["aria-pressed"],"true");
});
test("each new advanced workflow selects its own task while sharing the source controls",async()=>{
 for(const [index,id,label] of [[1,"zimage","Z-Image 去伪存真"],[2,"flux","FLUX 提质增速高清放大"]]){
  const f=fixture();await f.show();f.nodes.advancedToggle.listeners.click();f.nodes.advancedList.children[index].listeners.click();
  assert.equal(f.nodes.advancedTitle.textContent,label);
  upload(f,"input.jpg");await f.nodes.advancedUpload.listeners.click();await f.nodes.advancedRun.listeners.click();
  assert.equal(f.advancedSubmitted(),id);assert.match(f.nodes.history.children[0].children[0].textContent,new RegExp(label));
  assert.equal(f.counts().pasted,0);
 }
});
test("inpainting can save a custom LoRA name, paint a mask and retain the prompt",async()=>{
 const f=fixture();await f.show();f.nodes.advancedToggle.listeners.click();f.nodes.advancedList.children.find(b=>b.appId==="inpaint").listeners.click();
 upload(f,"input.jpg");await f.nodes.advancedUpload.listeners.click();
 f.nodes.inpaintLoraName.value="My repair.safetensors";
 await f.nodes.inpaintSaveLora.listeners.click();
 assert.equal(f.nodes.inpaintLoraList.children.length,3);
 f.nodes.inpaintPrompt.value="修复车灯";
 f.nodes.advancedMaskOverlay.listeners.pointerdown({clientX:100,clientY:100,pointerId:1,target:f.nodes.advancedMaskOverlay});
 f.nodes.advancedMaskOverlay.listeners.pointerup();
 await f.nodes.advancedRun.listeners.click();
 assert.equal(f.advancedSubmitted(),"inpaint");
 assert.equal(f.nodes.history.children.length,1);
 assert.equal(f.nodes.history.children[0].children[1].textContent,"修复车灯");
});
test("selection inpainting previews downloaded bytes without reopening Photoshop",async()=>{
 const f=fixture();await f.show();f.nodes.advancedToggle.listeners.click();f.nodes.advancedList.children.find(b=>b.appId==="inpaint").listeners.click();
 await f.nodes.advancedSelection.listeners.click();
 f.nodes.inpaintPrompt.value="修复车灯";
 f.nodes.advancedMaskOverlay.listeners.pointerdown({clientX:100,clientY:100,pointerId:1,target:f.nodes.advancedMaskOverlay});
 f.nodes.advancedMaskOverlay.listeners.pointerup();
 await f.nodes.advancedRun.listeners.click();
 assert.equal(f.events.at(-1),"paste");
 assert.equal(f.events.filter(event=>event==="preview").length,0);
 assert.match(f.nodes.history.children[0].children[3].src,/^data:image\/png;base64,/);
});


test("image-to-image count3 creates one task, ordered cards, and only first result auto-pastes",async()=>{
 const f=fixture();await f.show();
 f.nodes.advancedToggle.listeners.click();
 f.nodes.advancedList.children.find(b=>b.appId==="img2img").listeners.click();
 await f.nodes.advancedSelection.listeners.click();
 f.nodes.batchAmount.selectedIndex=2;f.nodes.img2imgDenoise.value=.42;
 await f.nodes.advancedRun.listeners.click();
 assert.equal(f.rhSubmitCount(),1);assert.equal(f.rhOptions().amount,3);assert.equal(f.rhOptions().denoise,.42);
 assert.equal(f.counts().pasted,1);
 assert.equal(f.nodes.history.children.length,3);
 for(let i=0;i<3;i++) {
  assert.ok(f.nodes.history.children[i].children[0].textContent.includes((i+1)+" / 3"));
  await action(f.nodes.history.children[i],"保存");
  assert.equal(f.saved[i][0],98+i);
 }
 await action(f.nodes.history.children[1],"贴回原位");
 assert.equal(f.counts().pasted,2);assert.equal(f.rhSubmitCount(),1);
});

test("LoRA dropdown adds and saves names, remembers separate workflow choices",async()=>{
 const f=fixture();await f.show();
 const select=id=>f.nodes.advancedList.children.find(b=>b.appId===id).listeners.click();
 select("flux");
 f.nodes.loraSelect.selectedIndex=f.nodes.inpaintLoraList.children.length-1;
 f.nodes.loraSelect.listeners.change();assert.equal(f.nodes.loraAdd.style.display,"block");
 f.nodes.inpaintLoraName.value="Vehicle.safetensors";
 await f.nodes.inpaintSaveLora.listeners.click();
 assert.equal(f.nodes.loraSelect.title,"Vehicle.safetensors");
 select("img2img");assert.equal(f.nodes.loraSelect.title,"F.1 Asian Girl亚洲人像_v1.0.safetensors");
 select("flux");assert.equal(f.nodes.loraSelect.title,"Vehicle.safetensors");
});

test("offscreen preview is released while original remains available for save",async()=>{
 const f=fixture();await f.show();await gen(f);
 const card=f.nodes.history.children[0];const preview=card.children.find(c=>c.className==="resultPreview");
 assert.match(preview.src,/^data:image/);
 card.getBoundingClientRect=()=>({top:10000,bottom:10100});
 f.nodes.scrollArea.listeners.scroll();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(preview.src,"");
 await action(card,"保存");assert.equal(f.saved[0][0],1);
});

test("every visible result including the last history card loads its preview",async()=>{
 const f=fixture();await f.show();
 for(let i=0;i<4;i++)await gen(f);
 assert.equal(f.nodes.history.children.length,4);
 for(const card of f.nodes.history.children){
  const preview=card.children.find(child=>child.className==="resultPreview");
  assert.match(preview.src,/^data:image\/png;base64,/);
 }
});

test("painted mask marks follow the displayed image when panel width changes",async()=>{
 const f=fixture();await f.show();
 f.nodes.advancedToggle.listeners.click();
 f.nodes.advancedList.children.find(b=>b.appId==="inpaint").listeners.click();
 await f.nodes.advancedSelection.listeners.click();
 const image=f.nodes.advancedSourcePreview,overlay=f.nodes.advancedMaskOverlay;
 image.naturalWidth=400;image.naturalHeight=400;
 image.listeners.load();
 overlay.getBoundingClientRect=()=>({left:0,top:0,width:Number.parseFloat(overlay.style.width),height:Number.parseFloat(overlay.style.height)});
 overlay.listeners.pointerdown({clientX:100,clientY:100,pointerId:1,target:overlay});
 overlay.listeners.pointerup();
 const before=Number.parseFloat(overlay.children[0].style.left);
 image.getBoundingClientRect=()=>({left:0,top:0,width:100,height:100});
 f.nodes.advancedMaskStage.getBoundingClientRect=()=>({left:0,top:0,width:100,height:100});
 f.windowListeners.resize();
 const after=Number.parseFloat(overlay.children[0].style.left);
 assert.ok(after<before/2+2);
 assert.equal(overlay.children.length,1);
});

test("changed selection refreshes its reference before edit and keeps added images",async()=>{
 const f=fixture();await f.show();f.select();await f.nodes.useSelection.listeners.click();
 upload(f,"detail.jpg");await f.nodes.addReference.listeners.click();
 f.changeSelection({left:10,top:10,right:90,bottom:90});
 f.nodes.prompt.value="修复车辆";await f.nodes.run.listeners.click();
 assert.equal(f.captures.length,2);
 assert.equal(f.nodes.references.children.length,2);
 assert.equal(f.counts().pasted,1);
 assert.match(f.nodes.status.textContent,/已贴回/);
});

test("advanced task uses current selection when no source image was chosen",async()=>{
 const f=fixture();await f.show();f.select();f.nodes.advancedToggle.listeners.click();
 await f.nodes.advancedList.children.find(b=>b.appId==="flux").listeners.click();
 await f.nodes.advancedRun.listeners.click();
 assert.equal(f.advancedSubmitted(),"flux");
 assert.equal(f.captures.length,1);
 assert.equal(f.counts().pasted,1);
});

test("inpaint opens current selection for painting and clears strokes if selection changes",async()=>{
 const f=fixture();await f.show();f.select();f.nodes.advancedToggle.listeners.click();
 await f.nodes.advancedList.children.find(b=>b.appId==="inpaint").listeners.click();
 assert.equal(f.captures.length,1);
 assert.match(f.nodes.advancedSourcePreview.src,/^data:image\/jpeg;base64,/);
 f.nodes.inpaintPrompt.value="修复车门";
 f.nodes.advancedMaskOverlay.listeners.pointerdown({clientX:100,clientY:100,pointerId:1,target:f.nodes.advancedMaskOverlay});
 f.nodes.advancedMaskOverlay.listeners.pointerup();
 f.changeSelection({left:10,top:10,right:90,bottom:90});
 await f.nodes.advancedRun.listeners.click();
 assert.equal(f.captures.length,2);
 assert.equal(f.rhSubmitCount(),0);
 assert.match(f.nodes.status.textContent,/重新绘制蒙版/);
});

function libraryNodes(root) {
  return [root,...root.children.flatMap(libraryNodes)];
}
function libraryClick(root,text) {
  const n=libraryNodes(root).find(n=>n.listeners.click && (n.textContent===text || (text==="词库" && n["aria-label"]==="打开提示词库") || (text==="保存" && n["aria-label"]==="保存提示词")));
  assert.ok(n,text);
  return n.listeners.click();
}
function openLibrary(f,id="prompt",action="词库") {
 const pending=libraryClick(f.nodes[id+"Library"],action);
 assert.ok(f.nodes.promptDialog.open);
 return pending;
}
test("only a compact accessible icon toolbar remains, with one native modal and no IPC",async()=>{
 const manifest=require("../plugin/manifest.json");
 assert.deepEqual(manifest.entrypoints.map(p=>p.id),["arkCanvas"]);
 assert.equal(manifest.requiredPermissions.ipc,undefined);
 const f=fixture();await f.show();
 for(const root of [f.nodes.promptLibrary,f.nodes.inpaintPromptLibrary]){
   const icons=libraryNodes(root).filter(n=>n.listeners.click);
   assert.deepEqual(icons.map(n=>n["aria-label"]),["保存提示词","打开提示词库"]);
   for (const icon of icons) {
     assert.equal(icon.textContent,"");assert.equal(icon.title,icon["aria-label"]);
     assert.equal(icon.role,"button");assert.equal(icon.tabindex,"0");
     assert.equal(icon.children.length,2);
     for (const img of icon.children) assert.ok(fs.existsSync(require.resolve("../plugin/"+img.src)));
   }
   assert.equal(root.children.length,1);
 }
 f.nodes.prompt.value="草稿";
 const pending=openLibrary(f),dialog=f.nodes.promptDialog;
 assert.equal(dialog.options.title,"提示词库");
 assert.doesNotMatch(libraryNodes(dialog).map(n=>n.textContent).join(""),/导入|导出|☆|★/);
 await libraryClick(dialog,"车漆与反射");await libraryClick(dialog,"车漆改色");
 await libraryClick(dialog,"取消");await pending;
 assert.equal(f.nodes.prompt.value,"草稿");assert.equal(dialog.children.length,0);
});
test("car templates validate parameters and append-only prompts preserve previous text",async()=>{
 const f=fixture();await f.show();const root=f.nodes.promptDialog,click=text=>libraryClick(root,text);
 f.nodes.prompt.value="草稿";
 let pending=openLibrary(f);
 await click("车漆与反射");await click("车漆改色");await click("填入提示词");
 assert.equal(f.nodes.prompt.value,"草稿");assert.ok(root.open);
 const param=libraryNodes(root).find(n=>n.placeholder==="例如 深海蓝金属漆");
 param.value="墨绿色珠光漆";param.listeners.input();
 await click("填入提示词");await pending;
 assert.match(f.nodes.prompt.value,/墨绿色珠光漆/);
 pending=openLibrary(f);
 await click("汽车辅助指令");await click("锁定车型");await click("追加指令");await pending;
 assert.match(f.nodes.prompt.value,/墨绿色珠光漆.*\n.*年款/);
 assert.equal(f.nodes.inpaintPrompt.value,"");assert.equal(f.request(),undefined);
});
test("small save dialog, personal edit, favorite and result routes keep original prompts",async()=>{
 const f=fixture();await f.show();const root=f.nodes.promptDialog,click=text=>libraryClick(root,text);
 f.nodes.prompt.value="固定指令";let pending=openLibrary(f,"prompt","保存");
 assert.equal(root.options.title,"保存提示词");await click("保存");await pending;
 assert.equal(f.nodes.promptLibrary.children.length,1);
 pending=openLibrary(f);await click("我的提示词");await click("固定指令");await click("编辑");
 libraryNodes(root).find(n=>n.placeholder==="取一个方便查找的名称").value="新名称";
 await click("保存");await click("新名称");await click("取消收藏");await click("收藏");await click("取消");await pending;
 await gen(f);f.nodes.prompt.value="另一条";
 await action(f.nodes.history.children[0],"收藏提示词");
 pending=openLibrary(f);await click("我的收藏");await click("test");await click("test");await pending;
 assert.equal(f.nodes.prompt.value,"test");assert.equal(f.nodes.history.children.length,1);
 f.nodes.advancedToggle.listeners.click();await f.nodes.advancedList.children.find(b=>b.appId==="inpaint").listeners.click();
 pending=openLibrary(f,"inpaintPrompt");
 await click("人像精修");await click("自然磨皮");await click("填入提示词");await pending;
 assert.match(f.nodes.inpaintPrompt.value,/毛孔/);assert.equal(f.nodes.prompt.value,"test");
});
test("search covers all groups and the selected category survives a reopened session",async()=>{
 const preferences=new Map(),f=fixture({preferences});await f.show();
 const root=f.nodes.promptDialog,pending=openLibrary(f);
 await libraryClick(root,"画面修复");
 const search=libraryNodes(root).find(n=>n.placeholder==="搜索全部提示词或分类");
 search.value="胎肩花纹";search.listeners.input();
 assert.ok(libraryNodes(root).some(n=>n.textContent==="轮胎精修"));
 root.close("reasonCanceled");await pending;
 const reopened=fixture({preferences});await reopened.show();const again=openLibrary(reopened);
 assert.ok(libraryNodes(reopened.nodes.promptDialog).some(n=>n.textContent==="老照片修复"));
 reopened.nodes.promptDialog.close();await again;
});
test("failed dialog opening keeps input and allows a retry",async()=>{
 const f=fixture({failShow:true});await f.show();f.nodes.prompt.value="保留输入";
 await libraryClick(f.nodes.promptLibrary,"词库");
 assert.match(f.nodes.status.textContent,/disabled/);
 assert.equal(f.nodes.prompt.value,"保留输入");
 const pending=openLibrary(f);f.nodes.promptDialog.close();await pending;
});

function typeKeyword(f,text,id="prompt") {
 const input=f.nodes[id];
 f.nodes.app.getBoundingClientRect=()=>({top:0,bottom:700,left:0,width:220});
 input.getBoundingClientRect=()=>({top:230,bottom:330,left:10,width:200});
 input.value=text;
 input.listeners.input({});
 return f.nodes.promptSuggestions;
}
test("prompt suggestions stay out of the layout, preserve the draft and require explicit acceptance",async()=>{
 const f=fixture();await f.show();
 const input=f.nodes.prompt;
 const popup=typeKeyword(f,"保持车身，锁定轮毂");
 assert.equal(popup.style.display,"block");
 assert.equal(popup.children[0].children[0].textContent,"锁定轮毂");
 assert.equal(input.value,"保持车身，锁定轮毂");
 let stops=0;
 const key=key=>input.listeners.keydown({key,preventDefault(){stops++;}});
 await key("Enter");assert.equal(stops,0);
 typeKeyword(f,"保持车身，锁定轮毂");
 await key("ArrowDown");await key("Enter");assert.equal(stops,2);
 assert.match(input.value,/^保持车身，不改变轮毂样式/);
 assert.equal(popup.style.display,"none");assert.equal(f.request(),undefined);
 typeKeyword(f,"车漆");await key("Escape");
 assert.equal(input.value,"车漆");assert.equal(popup.style.display,"none");
});
test("IME composition, loss of focus and mode changes dismiss without applying",async()=>{
 const f=fixture();await f.show();const input=f.nodes.prompt;
 input.listeners.compositionstart();
 const popup=typeKeyword(f,"自然磨皮");
 assert.equal(popup.style.display,"none");
 input.listeners.compositionend();assert.equal(popup.style.display,"block");
 await input.listeners.keydown({key:"Enter",isComposing:true,preventDefault(){throw Error("IME");}});
 assert.equal(input.value,"自然磨皮");
 input.listeners.blur();assert.equal(popup.style.display,"none");
 typeKeyword(f,"自然磨皮");f.nodes.modeGenerate.listeners.click();
 assert.equal(popup.style.display,"none");
});
test("template suggestions collect the parameter before replacing only the matched term",async()=>{
 const f=fixture();await f.show();const input=f.nodes.prompt;
 const popup=typeKeyword(f,"锁定视角，车漆改色");
 const pending=popup.children[0].listeners.click();
 assert.ok(f.nodes.promptDialog.open);
 const param=libraryNodes(f.nodes.promptDialog).find(n=>n.placeholder==="例如 深海蓝金属漆");
 param.value="珍珠白";param.listeners.input();await libraryClick(f.nodes.promptDialog,"填入提示词");await pending;
 assert.match(input.value,/^锁定视角，将汽车原有车漆更换为珍珠白/);
 assert.doesNotMatch(input.value,/【/);
 assert.equal(f.request(),undefined);
});
test("repaint suggestions use the correct field and open above when space is short",async()=>{
 const f=fixture();await f.show();f.nodes.prompt.value="未改动";
 f.nodes.advancedToggle.listeners.click();await f.nodes.advancedList.children.find(b=>b.appId==="inpaint").listeners.click();
 const popup=typeKeyword(f,"自然磨皮","inpaintPrompt");
 f.nodes.inpaintPrompt.getBoundingClientRect=()=>({top:570,bottom:670,left:10,width:200});
 f.nodes.inpaintPrompt.listeners.input({});
 assert.ok(parseFloat(popup.style.top)<570);
 await popup.children[0].listeners.click();
 assert.match(f.nodes.inpaintPrompt.value,/毛孔/);
 assert.equal(f.nodes.prompt.value,"未改动");
});

test("Spectrum delayed commit and unavailable caret trigger matching only while focused",async()=>{
 const f=fixture();await f.show();const input=f.nodes.prompt;
 const popup=typeKeyword(f,"");
 input.listeners.focus();
 const tick=()=>f.timers.forEach(fn=>fn());
 input.value="车漆";input.selectionStart=input.selectionEnd=0;tick();
 assert.equal(popup.children.length,4);
 assert.equal(popup.style.height,"128px");
 f.windowListeners.resize();
 assert.equal(popup.style.display,"block");
 await input.listeners.keydown({key:"Escape",preventDefault(){}});tick();
 assert.equal(popup.style.display,"none");
 input.selectionStart=input.selectionEnd=-1;input.value="锁定轮毂";tick();
 assert.equal(popup.children[0].children[0].textContent,"锁定轮毂");
 input.listeners.blur();input.value="自然磨皮";tick();
 assert.equal(popup.style.display,"none");
 assert.equal(f.timers.size,0);
});

test("mouse completion avoids native select-all and legacy keys require explicit choice",async()=>{
 const f=fixture();await f.show();const input=f.nodes.prompt;
 let calls=0;input.focus=()=>calls++;
 const popup=typeKeyword(f,"保留构图，车漆");
 await popup.children[0].listeners.click();
 assert.match(input.value,/^保留构图，保持原车漆/);
 assert.equal(calls,0);
 typeKeyword(f,"保持原色，锁定轮毂");
 const key=keyCode=>input.listeners.keydown({keyCode,preventDefault(){}});
 await key(40);await key(13);
 assert.match(input.value,/^保持原色，不改变轮毂样式/);
});
