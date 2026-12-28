const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const logic = require("../plugin/edit-core.js");
const core = require("../plugin/core.js");
test("selection is clipped to canvas with original offsets retained", () => {
  const g = logic.geometry({left: -3, top: 20, right: 400, bottom: 250},300,200,20);
  assert.deepEqual(g.bounds,{left:0,top:20,right:300,bottom:200});
  assert.equal(g.width,300); assert.equal(g.height,180);
});
test("invalid selection geometry and transition percentages are rejected", () => {
  for (const percent of [-1,70.5,71,NaN]) assert.throws(() => logic.geometry({left:0,top:0,right:100,bottom:100},100,100,percent));
  assert.equal(logic.geometry({left:0,top:0,right:100,bottom:100},100,100,1).percent,1);
  assert.throws(() => logic.geometry(null,100,100,20));
  assert.equal(logic.geometry({left:0,top:0,right:5000,bottom:5000},5000,5000,20).width,5000);
  assert.throws(() => logic.geometry({left:0,top:0,right:1000,bottom:16},1000,1000,20));
});
test("15/20/25% masks have black borders, opaque centres and symmetric smooth ramps", () => {
  for (const p of [15,20,25]) {
    const w=200,h=100,m=logic.mask(w,h,p);
    for(let x=0;x<w;x++) { assert.equal(m[x],0); assert.equal(m[(h-1)*w+x],0); }
    assert.equal(m[50*w+100],255);
    assert.equal(m[50*w+w*p/100],255);
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
      assert.equal(m[y*w+x],m[y*w+w-1-x]);
      assert.equal(m[y*w+x],m[(h-1-y)*w+x]);
    }
    for(let x=1;x<w/2;x++) assert.ok(m[50*w+x]>=m[50*w+x-1]);
  }
  assert.ok(logic.mask(200,100,25)[50*200+20] < logic.mask(200,100,15)[50*200+20]);
});
test("edit always requests fixed 5.5 and literal 2K, with crop ratio in prompt", () => {
  const input={model:"ep-test",prompt:"鎹㈡垚绾㈣壊",family:"5.5",size:"2K",images:["external"],transparent:true};
  for(const [width,height] of [[16,256],[256,16],[330,540],[1000,1000]]) {
    const r=logic.request(core,input,{width,height,image:"captured"});
    assert.deepEqual(r.image,["captured","external"]); assert.equal(r.background,"transparent");
    assert.match(r.prompt,/透明背景/);
    assert.equal(r.output_format,"png"); assert.ok(r.prompt.includes("鎹㈡垚绾㈣壊"));
    assert.equal(r.size,"2K");
    assert.equal(r.model,"doubao-seedream-5-5-261028");
    assert.ok(r.prompt.includes(width+":"+height));
    assert.equal(r.mask,undefined);
  }
  assert.equal(logic.request(core,{...input,family:"4.0",size:"4K",model:"old"},{width:100,height:100,image:"x"}).size,"2K");
  const reordered=logic.request(core,input,{width:100,height:100,image:"captured"},1);
  assert.deepEqual(reordered.image,["external","captured"]);assert.match(reordered.prompt,/图2是需要编辑的选区/);
  const opaque=logic.request(core,{...input,transparent:false},{width:100,height:100,image:"captured"});
  assert.equal(opaque.background,"opaque");assert.doesNotMatch(opaque.prompt,/透明背景/);
});
test("paste protects original document identity, canvas and history", () => {
  const snap={documentID:1,documentWidth:100,documentHeight:100,historyID:3};
  const doc={id:1,width:100,height:100,activeHistoryState:{id:3}};
  logic.verifyTarget(doc,snap);
  for(const changed of [null,{...doc,id:2},{...doc,width:101},{...doc,activeHistoryState:{id:4}}]) assert.throws(()=>logic.verifyTarget(changed,snap));
});
function hostFixture(failMask=false,legacyFrame=false) {
  const calls=[];
  const data={dispose(){calls.push("dispose");if(failMask==="dispose")throw undefined;}};
  let transform=[10,20,2010,20,2010,1620,10,1620];
  const layer={id:7,kind:"smart",boundsNoEffects:{left:10,top:20,right:2010,bottom:1620},async scale(w,h){calls.push(["scale",w,h]);this.boundsNoEffects={left:10,top:20,right:110,bottom:100};transform=[10,20,110,20,110,100,10,100];},async translate(x,y){calls.push(["translate",x,y]);}};
  const doc={id:1,width:400,height:300,activeHistoryState:{id:4},selection:{bounds:{left:30,top:40},async deselect(){calls.push("deselect");},async selectRectangle(bounds,mode,feather){calls.push(["nativeSelection",bounds,mode,feather]);if(failMask==="restore")throw undefined;}},layers:[layer],activeLayers:[layer]};
  const source={id:2,width:2000,height:1600,layers:[{boundsNoEffects:{left:0,top:0,right:2000,bottom:1600}}],closeWithoutSaving(){calls.push("sourceClose");}};
  const ctx={hostControl:{async registerAutoCloseDocument(){},async suspendHistory(){calls.push("suspend");return 5;},async resumeHistory(id,commit){calls.push(["resume",id,commit]);}}};
  const ps={app:{documents:[doc],activeDocument:doc,async open(){calls.push("sourceOpen");return source;}},core:{async executeAsModal(fn){if(failMask==="modal")throw {number:9};await fn(ctx);}},constants:{LayerKind:{SMARTOBJECT:"smart"},AnchorPosition:{TOPLEFT:"topLeft"},SelectionType:{REPLACE:"replace"}},action:{async batchPlay(items){calls.push([items[0]._obj,items[0]]);return items[0]._obj==="get" ? [{smartObjectMore:legacyFrame ? undefined : {transform}}] : [{}];}},imaging:{
    async getSelection(){return {imageData:data,sourceBounds:{left:30,top:40}};},
    async putSelection(o){calls.push(["selection",o.targetBounds]);},
    async createImageDataFromBuffer(bytes,o){calls.push(["maskBytes",bytes.length]);assert.equal(o.components,1);return data;},
    async putLayerMask(o){calls.push(["mask",o.targetBounds]);if(failMask===true||failMask==="opaque")throw failMask === "opaque" ? {number:1234} : new Error("mask failure");}
  }};
  const sandbox={module:{exports:{}},require(name){if(name==="photoshop")return ps;if(name==="uxp")return{storage:{localFileSystem:{createSessionToken(){return "original-file";}}}};if(name==="./edit-core.js")return logic;if(name==="./mask-editor.js")return require("../plugin/mask-editor.js");throw new Error(name);}};
  vm.runInNewContext(fs.readFileSync(require.resolve("../plugin/selection-edit.js"),"utf8"),sandbox);
  return {ps,edit:sandbox.module.exports,calls,doc,snapshot:{documentID:1,documentWidth:400,documentHeight:300,historyID:4,width:100,height:80,percent:20,bounds:{left:30,top:40}}};
}
test("embeds original smart object, transforms to crop and restores selection in one history step",async()=>{
  const f=hostFixture();await f.edit.paste({},f.snapshot);
  const placement=f.calls.find(x=>x[0]==="placeEvent")[1];assert.equal(placement.null._path,"original-file");assert.equal(placement.linked,false);
  assert.deepEqual(f.calls.find(x=>x[0]==="scale"),["scale",5,5]);
  assert.deepEqual(f.calls.find(x=>x[0]==="translate"),["translate",20,20]);
  assert.ok(!f.calls.includes("sourceOpen"));
  const mask=f.calls.find(x=>x[0]==="mask");assert.equal(mask[1].left,30);assert.equal(mask[1].top,40);
  assert.ok(f.calls.some(x=>x[0]==="selection"));
  assert.ok(f.calls.some(x=>x[0]==="resume"&&x[2]===true));
});
test("older hosts fall back to source metadata when smart-object frame is unavailable",async()=>{
  const f=hostFixture(false,true);await f.edit.paste({},f.snapshot);
  assert.ok(f.calls.includes("sourceOpen"));
  assert.ok(f.calls.some(x=>x[0]==="resume"&&x[2]===true));
});
test("transparent visible bounds do not change the full-canvas placement",async()=>{
  const f=hostFixture();
  f.doc.activeLayers[0].boundsNoEffects={left:510,top:420,right:1510,bottom:1220};
  await f.edit.paste({},f.snapshot);
  assert.deepEqual(f.calls.find(x=>x[0]==="scale"),["scale",5,5]);
  assert.deepEqual(f.calls.find(x=>x[0]==="translate"),["translate",20,20]);
  assert.ok(!f.calls.includes("sourceOpen"));
});
test("mask failure rolls back smart object instead of leaving an unmasked overlay",async()=>{
  const f=hostFixture(true);await assert.rejects(f.edit.paste({},f.snapshot),/mask failure/);
  assert.ok(f.calls.some(x=>x[0]==="resume"&&x[2]===false));
  assert.ok(f.calls.includes("dispose"));
});
test("painted mask writes bounded rows and reports opaque Photoshop failures with a stage",async()=>{
  const f=hostFixture();f.snapshot.paintStrokes=[{size:10,points:[{x:.5,y:.5}]}];
  await f.edit.paste({},f.snapshot);
  assert.ok(f.calls.some(x=>Array.isArray(x)&&x[0]==="make"&&x[1].using._value==="hideAll"));
  assert.ok(f.calls.some(x=>Array.isArray(x)&&x[0]==="maskBytes"));
  const failed=hostFixture("opaque");failed.snapshot.paintStrokes=f.snapshot.paintStrokes;
  await assert.rejects(failed.edit.paste({},failed.snapshot),/写入蒙版第 1–80 行失败：Photoshop 错误码 1234/);
  assert.ok(failed.calls.some(x=>x[0]==="resume"&&x[2]===false));
});
test("cleanup after a committed paste cannot trigger a duplicate retry",async()=>{
  const f=hostFixture("dispose");
  await f.edit.paste({},f.snapshot);
  assert.ok(f.calls.some(x=>x[0]==="resume"&&x[2]===true));
  assert.ok(!f.calls.some(x=>x[0]==="resume"&&x[2]===false));
});
test("retry recognizes the already committed result layer without placing another copy",async()=>{
  const f=hostFixture();f.snapshot.pasteToken="#same-result";
  const first=await f.edit.paste({},f.snapshot);
  assert.equal(first.alreadyPlaced,false);
  const count=f.calls.filter(x=>Array.isArray(x)&&x[0]==="placeEvent").length;
  f.doc.activeHistoryState.id=5;
  const retry=await f.edit.paste({},f.snapshot);
  assert.equal(retry.alreadyPlaced,true);
  assert.equal(f.calls.filter(x=>Array.isArray(x)&&x[0]==="placeEvent").length,count);
});
test("modal contention is reported before a paste begins",async()=>{
  const f=hostFixture("modal");
  await assert.rejects(f.edit.paste({},f.snapshot),/进入 Photoshop 贴回操作失败：Photoshop 正在执行其他操作/);
  assert.ok(!f.calls.some(x=>x[0]==="placeEvent"));
});
test("transparent source uses its full canvas frame instead of stretching visible pixels",()=>{
  const fit=logic.placement({width:2000,height:1000},{left:500,top:100,right:1500,bottom:900},{left:10,top:20,right:1010,bottom:820},{bounds:{left:300,top:400},width:1000,height:500});
  assert.equal(fit.scaleX,50);assert.equal(fit.scaleY,50);
  assert.equal(fit.left,550);assert.equal(fit.top,450);
  const wide=logic.placement({width:2000,height:1000},{left:0,top:0,right:2000,bottom:1000},{left:0,top:0,right:2000,bottom:1000},{bounds:{left:0,top:0},width:1000,height:1000});
  assert.equal(wide.scaleX,100);assert.equal(wide.scaleY,100);assert.equal(wide.left,-500);
});
test("smart-object transform uses the full transparent canvas for placement",()=>{
  const placed=logic.smartFrame([510,420,1510,420,1510,1220,510,1220]);
  assert.deepEqual(placed,{left:510,top:420,width:1000,height:800});
  assert.deepEqual(logic.framePlacement(placed,{bounds:{left:300,top:400},width:1000,height:500}),
    {scaleX:100,scaleY:100,width:1000,height:800,left:300,top:250});
  assert.equal(logic.smartFrame([0,0,100,2,100,100,0,100]),null);
});
test("large selection writes the exact transition in bounded mask tiles",async()=>{
  const f=hostFixture();f.snapshot.width=5000;f.snapshot.height=4000;f.snapshot.percent=25;
  await f.edit.paste({},f.snapshot);
  assert.ok(f.calls.some(x=>Array.isArray(x)&&x[0]==="make"&&x[1].using._value==="hideAll"));
  const tiles=f.calls.filter(x=>Array.isArray(x)&&x[0]==="maskBytes");
  assert.equal(tiles.length,10);assert.ok(tiles.every(x=>x[1]<=2000000));
  assert.equal(f.calls.filter(x=>Array.isArray(x)&&x[0]==="mask").length,10);
});
test("solid rectangular selection is restored without copying a full-size selection buffer",async()=>{
  const f=hostFixture();f.doc.selection.solid=true;
  f.doc.selection.bounds=Object.defineProperties({},Object.fromEntries(Object.entries({left:30,top:40,right:130,bottom:120}).map(([key,value])=>[key,{value,enumerable:false}])));
  await f.edit.paste({},f.snapshot);
  assert.ok(f.calls.some(x=>Array.isArray(x)&&x[0]==="nativeSelection"&&x[2]==="replace"&&x[1].left===30&&x[1].right===130));
  assert.ok(!f.calls.some(x=>Array.isArray(x)&&x[0]==="selection"));
});
test("a failed selection restore preserves the committed smart object and reports a warning",async()=>{
  const f=hostFixture("restore");f.doc.selection.solid=true;
  f.doc.selection.bounds={left:30,top:40,right:130,bottom:120};
  const result=await f.edit.paste({},f.snapshot);
  assert.equal(result.selectionWarning,true);
  assert.ok(f.calls.some(x=>x[0]==="resume"&&x[2]===true));
  assert.ok(!f.calls.some(x=>x[0]==="resume"&&x[2]===false));
});
test("mask tile rows exactly match the full smooth transition",()=>{
 const full=logic.mask(120,80,35);
 const rows=new Uint8Array([...logic.maskRows(120,80,35,0,31),...logic.maskRows(120,80,35,31,49)]);
 assert.deepEqual(rows,full);
});
test("all 15 mask stops are finite and symmetric; zero is fully opaque and 70 overlaps",()=>{
 for(let p=0;p<=70;p+=5){const m=logic.mask(100,80,p);assert.equal(m.length,8000);assert.equal(m[2001],m[2098]);if(p===0)assert.ok(m.every(v=>v===255));else assert.equal(m[0],0);}
 assert.ok(logic.mask(100,80,70)[4050]<255);
});
test("large selection snapshot uses Photoshop bicubic reduction at 3000px without changing original",async()=>{
 const calls=[];const jpeg=new Uint8Array([255,216,255,217]);let tempDeleted=false;
 const file={async read(){return jpeg;},async delete(){tempDeleted=true;}};
 const copy={id:2,width:6000,height:4000,selection:{async deselect(){calls.push("deselect");}},async crop(bounds){calls.push(["crop",bounds]);},async resizeImage(w,h,res,method){calls.push(["resize",w,h,method]);},async flatten(){calls.push("flatten");},saveAs:{async jpg(entry,options){assert.equal(entry,file);assert.equal(options.quality,12);calls.push("jpg");}},closeWithoutSaving(){calls.push("close");}};
 const doc={id:1,width:8000,height:6000,mode:"rgb",activeHistoryState:{id:9},selection:{solid:true,bounds:{left:500,top:300,right:6500,bottom:4300}},async duplicate(name,merged){assert.equal(merged,true);calls.push("duplicate");return copy;}};
 const ps={app:{documents:[doc],activeDocument:doc},constants:{DocumentMode:{RGB:"rgb"},ResampleMethod:{BICUBICSHARPER:"bicubicSharper"}},core:{async executeAsModal(fn){await fn({hostControl:{async registerAutoCloseDocument(id){assert.equal(id,2);}}});}},imaging:{
   async getPixels(){calls.push("trimmedRead");return {imageData:{width:2999,height:2000,dispose(){calls.push("pixelsDisposed");}}};},
   async encodeImageData(){throw new Error("trimmed pixels must not be encoded");}
 }};
 const sandbox={module:{exports:{}},require(name){if(name==="photoshop")return ps;if(name==="uxp")return{storage:{formats:{binary:"binary"},localFileSystem:{async getTemporaryFolder(){return{async createFile(){return file;}}}}}};if(name==="./edit-core.js")return logic;if(name==="./mask-editor.js")return require("../plugin/mask-editor.js");if(name==="./core.js")return core;throw new Error(name);}};
 vm.runInNewContext(fs.readFileSync(require.resolve("../plugin/selection-edit.js"),"utf8"),sandbox);
 const snap=await sandbox.module.exports.capture(20);
 assert.deepEqual(calls.find(x=>Array.isArray(x)&&x[0]==="resize"),["resize",3000,2000,"bicubicSharper"]);
 assert.ok(calls.includes("trimmedRead"));assert.ok(calls.includes("pixelsDisposed"));
 assert.equal(snap.width,6000);assert.equal(snap.height,4000);assert.equal(snap.bounds.left,500);assert.equal(snap.documentID,1);assert.ok(snap.image.startsWith("data:image/jpeg;base64,"));assert.equal(ps.app.activeDocument,doc);assert.equal(tempDeleted,true);
});
test("selection snapshot reads the composite at 3000px without opening another document",async()=>{
 const calls=[];const jpeg="/9j/2Q==";let disposed=false;
 const doc={id:1,width:8000,height:6000,mode:"rgb",activeHistoryState:{id:9},selection:{solid:true,bounds:{left:500,top:300,right:6500,bottom:4300}},async duplicate(){throw new Error("should not duplicate");}};
 const ps={app:{documents:[doc],activeDocument:doc},constants:{DocumentMode:{RGB:"rgb"}},core:{async executeAsModal(){throw new Error("read-only capture must not enter modal state");}},imaging:{
   async getPixels(options){calls.push(options);return {imageData:{width:3000,height:2000,dispose(){disposed=true;}}};},
   async encodeImageData(options){assert.equal(options.base64,true);return jpeg;}
 }};
 const sandbox={module:{exports:{}},require(name){if(name==="photoshop")return ps;if(name==="uxp")return{storage:{}};if(name==="./edit-core.js")return logic;if(name==="./mask-editor.js")return require("../plugin/mask-editor.js");throw new Error(name);}};
 vm.runInNewContext(fs.readFileSync(require.resolve("../plugin/selection-edit.js"),"utf8"),sandbox);
 const snap=await sandbox.module.exports.capture(20);
 assert.equal(calls.length,1);assert.equal(calls[0].documentID,1);
 assert.deepEqual({...calls[0].sourceBounds},{left:500,top:300,right:6500,bottom:4300});
 assert.deepEqual({...calls[0].targetSize},{width:3000,height:2000});
 assert.equal(snap.image,"data:image/jpeg;base64,"+jpeg);
 assert.equal(snap.captureMode,"direct");
 assert.equal(snap.width,6000);assert.equal(snap.height,4000);assert.equal(disposed,true);
});
test("selection read retries inside modal without duplicating a document",async()=>{
 let inModal=false,reads=0;
 const doc={id:1,width:400,height:300,mode:"rgb",activeHistoryState:{id:9},selection:{solid:true,bounds:{left:10,top:20,right:210,bottom:120}},async duplicate(){throw new Error("unexpected duplicate");}};
 const ps={app:{documents:[doc],activeDocument:doc},constants:{DocumentMode:{RGB:"rgb"}},core:{async executeAsModal(fn){inModal=true;try{await fn({});}finally{inModal=false;}}},imaging:{
   async getPixels(){reads++;if(!inModal)throw new Error("modal required");return {imageData:{width:200,height:100,dispose(){}}};},
   async encodeImageData(){return "/9j/2Q==";}
 }};
 const sandbox={module:{exports:{}},require(name){if(name==="photoshop")return ps;if(name==="uxp")return{storage:{}};if(name==="./edit-core.js")return logic;if(name==="./mask-editor.js")return require("../plugin/mask-editor.js");throw new Error(name);}};
 vm.runInNewContext(fs.readFileSync(require.resolve("../plugin/selection-edit.js"),"utf8"),sandbox);
 const snap=await sandbox.module.exports.capture(20);
 assert.equal(reads,2);assert.equal(snap.captureMode,"modal");
 assert.equal(snap.image,"data:image/jpeg;base64,/9j/2Q==");
});
test("read-only snapshot rejects a selection changed while Photoshop was reading pixels",async()=>{
 const doc={id:1,width:500,height:500,mode:"rgb",activeHistoryState:{id:1},selection:{solid:true,bounds:{left:20,top:20,right:120,bottom:120}}};
 const ps={app:{documents:[doc],activeDocument:doc},constants:{DocumentMode:{RGB:"rgb"}},core:{async executeAsModal(){throw new Error("must not enter modal state");}},imaging:{
   async getPixels(){doc.selection.bounds={left:30,top:20,right:130,bottom:120};return {imageData:{width:100,height:100,dispose(){}}};},
   async encodeImageData(){return "/9j/2Q==";}
 }};
 const sandbox={module:{exports:{}},require(name){if(name==="photoshop")return ps;if(name==="uxp")return{storage:{}};if(name==="./edit-core.js")return logic;if(name==="./mask-editor.js")return require("../plugin/mask-editor.js");throw new Error(name);}};
 vm.runInNewContext(fs.readFileSync(require.resolve("../plugin/selection-edit.js"),"utf8"),sandbox);
 await assert.rejects(sandbox.module.exports.capture(20),/读取选区期间原文档或选区发生变化/);
});


test("layer scope excludes siblings above the anchor and preserves its ancestor groups",()=>{
 const f=hostFixture();
 const layers=[{id:9},{id:8,layers:[{id:7},{id:6},{id:5}]},{id:4}];
 const scope=f.edit.layerScope(layers,6);
 assert.equal(scope.anchor.id,6);
 assert.deepEqual(Array.from(scope.above,l=>l.id),[9,7]);
 assert.equal(f.edit.layerScope(layers,99),null);
});

test("paste locates the captured layer inside a group instead of moving to document top",async()=>{
 const f=hostFixture(),anchor={id:20};
 f.doc.layers=[{id:30},{id:21,layers:[anchor]}];
 f.snapshot.anchorLayerID=20;
 let moved;
 f.doc.activeLayers[0].move=async target=>{moved=target;};
 // Fixture normally only needs transform constants.
 const file=fs.readFileSync(require.resolve("../plugin/selection-edit.js"),"utf8");
 assert.ok(file.includes("PLACEBEFORE"));
 // Add constants via fixture below.
 f.ps.constants.ElementPlacement={PLACEBEFORE:"before"};
 await f.edit.paste({},f.snapshot);
 assert.equal(moved,anchor);
 assert.ok(f.calls.some(c=>c[0]==="select" && c[1]._target[0]._id===20));
});

test("scoped capture restores upper-layer visibility and history on success and on failure",async()=>{
 for(const fail of [false,true]) {
  const upper={id:3,visible:true},anchor={id:2,visible:true},lower={id:1,visible:true};
  const doc={id:1,width:100,height:100,mode:"rgb",activeHistoryState:{id:4},activeLayers:[anchor],layers:[upper,anchor,lower],selection:{solid:true,bounds:{left:0,top:0,right:100,bottom:100}}};
  let rolledBack=false;
  const ps={app:{documents:[doc],activeDocument:doc},constants:{DocumentMode:{RGB:"rgb"}},core:{async executeAsModal(fn){await fn({hostControl:{async suspendHistory(){return 1;},async resumeHistory(id,commit){assert.equal(commit,false);upper.visible=true;doc.activeHistoryState.id=4;rolledBack=true;}}});}},action:{async batchPlay(items){assert.equal(items[0].null[0]._id,3);upper.visible=false;doc.activeHistoryState.id=5;return [{}];}},imaging:{async getPixels(){assert.equal(upper.visible,false);assert.equal(anchor.visible,true);assert.equal(lower.visible,true);if(fail)throw new Error("read failed");return{imageData:{width:100,height:100,dispose(){}}};},async encodeImageData(){return "/9j/";}}};
  const sandbox={module:{exports:{}},require(name){if(name==="photoshop")return ps;if(name==="uxp")return{storage:{}};if(name==="./edit-core.js")return logic;if(name==="./mask-editor.js")return require("../plugin/mask-editor");throw new Error(name);}};
  vm.runInNewContext(fs.readFileSync(require.resolve("../plugin/selection-edit.js"),"utf8"),sandbox);
  if(fail)await assert.rejects(sandbox.module.exports.capture(20));
  else {const snap=await sandbox.module.exports.capture(20);assert.equal(snap.anchorLayerID,2);assert.equal(snap.historyID,4);}
  assert.equal(upper.visible,true);assert.equal(rolledBack,true);
 }
});
