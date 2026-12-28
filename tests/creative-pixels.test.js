"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const vm=require("node:vm");
const fs=require("node:fs");
const UPNG=require("../plugin/vendor/upng.js");
const {thumbnail}=require("../plugin/preview.js");
const masks=require("../plugin/mask-editor.js");
const logic=require("../plugin/edit-core.js");

test("PNG downsampling weights semi-transparent edges and ignores RGB hidden under zero alpha",()=>{
  const width=24,height=16,pixels=new Uint8Array(width*height*4);
  for(let i=0;i<pixels.length;i+=4) pixels.set([0,0,255,0],i);
  pixels.set([255,0,0,255],0);
  pixels.set([0,255,0,128],4);
  const png=new Uint8Array(UPNG.encode([pixels.buffer],width,height,0));
  // A subarray must not include other bytes from the same allocation.
  const chunk=new Uint8Array(png.length+12).fill(99);
  chunk.set(png,5);
  const saved=chunk.slice();
  const result=thumbnail(chunk.subarray(5,5+png.length),12);
  const decoded=UPNG.decode(result.bytes.buffer);
  assert.deepEqual([decoded.width,decoded.height],[12,8]);
  const rgba=new Uint8Array(UPNG.toRGBA8(decoded)[0]);
  assert.deepEqual([...rgba.slice(0,8)],[170,85,0,96,0,0,0,0]);
  assert.deepEqual(chunk,saved);
});

const strokes=[
  {size:18,points:[{x:.2,y:.1},{x:.2,y:.8},{x:.8,y:.8}]},
  {size:10,points:[{x:.15,y:.34},{x:.6,y:.7}]},
  {size:9,points:[{x:.85,y:.1}]}
];
test("overlapping and disjoint strokes have no tile seams or alpha outside the uploaded mask",()=>{
  const w=120,h=80;
  const rgb=masks.raster(w,h,strokes);
  const hard=masks.alphaRows(w,h,strokes,0,0,h);
  const soft=masks.alphaRows(w,h,strokes,43,0,h);
  assert.ok(soft.some(a=>a>0 && a<255));
  assert.equal(soft[8*w+102],255);
  assert.equal(soft[8*w+66],0);
  const tiles=new Uint8Array(w*h);
  for(let y=0;y<h;y+=7) tiles.set(masks.alphaRows(w,h,strokes,43,y,Math.min(7,h-y)),y*w);
  assert.deepEqual(tiles,soft);
  for(let i=0;i<hard.length;i++){
    assert.equal(hard[i],255-rgb[i*3]);
    assert.ok(soft[i]<=hard[i]);
  }
});

function photoshop({failMask=false}={}){
  const effects=[],releases=[];
  const feather=new Uint8Array([0,40,100,0,90,0,255,0,0,120,0,80]);
  const layer={
    id:7,kind:"smart",boundsNoEffects:{left:24,top:11,right:62,bottom:48},
    async scale(x,y){effects.push(["scale",x,y]);},
    async translate(x,y){effects.push(["translate",x,y]);}
  };
  const doc={
    id:1,width:800,height:600,activeHistoryState:{id:9},
    layers:[layer],activeLayers:[layer],
    selection:{bounds:{left:42,top:35,right:46,bottom:38},solid:false,async deselect(){effects.push("deselect");}}
  };
  const other={id:2};
  const ctx={hostControl:{
    async suspendHistory(){return 5;},
    async resumeHistory(id,commit){effects.push(["history",id,commit]);}
  }};
  const ps={
    app:{documents:[doc,other],activeDocument:doc},
    constants:{LayerKind:{SMARTOBJECT:"smart"},AnchorPosition:{TOPLEFT:"top-left"}},
    core:{async executeAsModal(callback){effects.push("modal");return callback(ctx);}},
    action:{async batchPlay([event]){
      if(event._obj==="get")return [{smartObjectMore:{transform:[0,0,120,0,120,80,0,80]}}];
      effects.push(event._obj);return [{}];
    }},
    imaging:{
      async getSelection(){
        effects.push("read selection");
        return {imageData:{pixels:feather.slice(),dispose(){releases.push("selection");}},sourceBounds:{left:40,top:33}};
      },
      async createImageDataFromBuffer(bytes){return {bytes,dispose(){releases.push("mask");}};},
      async putLayerMask({targetBounds,imageData,replace}){
        if(failMask) throw Error("mock mask failure");
        effects.push(["mask",targetBounds.left,targetBounds.top,replace,imageData.bytes.length]);
      },
      async putSelection({documentID,targetBounds,imageData,replace}){
        effects.push(["restore",documentID,targetBounds.left,targetBounds.top,replace,...imageData.pixels]);
      }
    }
  };
  const modules={photoshop:ps,uxp:{storage:{localFileSystem:{createSessionToken:()=>"test-image"}}},
    "./edit-core.js":logic,"./mask-editor.js":masks};
  const sandbox={module:{exports:{}},require:id=>modules[id]};
  vm.runInNewContext(fs.readFileSync(require.resolve("../plugin/selection-edit.js"),"utf8"),sandbox);
  const snapshot={documentID:1,documentWidth:800,documentHeight:600,historyID:9,width:120,height:80,
    bounds:{left:18,top:9,right:138,bottom:89},percent:43,paintStrokes:strokes,pasteToken:"#test"};
  return {edit:sandbox.module.exports,snapshot,ps,other,effects,feather,releases,layer};
}

test("non-solid capture is rejected before touching the document or rendering a rectangular approximation",async()=>{
  const host=photoshop();
  await assert.rejects(host.edit.capture(0),/矩形选框/);
  assert.deepEqual(host.effects,[]);
});

test("paste restores feathered selection pixels at the saved source offset and returns to the other document",async()=>{
  const host=photoshop();
  host.ps.app.activeDocument=host.other;
  const result=await host.edit.paste({},host.snapshot);
  assert.equal(result.selectionWarning,false);
  assert.deepEqual(host.effects,[
    "modal","read selection","deselect","placeEvent",["scale",100,100],["translate",18,9],
    "make",["mask",18,9,false,9600],["restore",1,40,33,true,...host.feather],["history",5,true]
  ]);
  assert.deepEqual(host.releases,["mask","selection"]);
  assert.equal(host.ps.app.activeDocument,host.other);
  assert.equal((await host.edit.paste({},host.snapshot)).alreadyPlaced,true);
  assert.equal(host.effects.filter(x=>x==="placeEvent").length,1);
});

test("failed paint-mask write rolls back, frees both buffers and leaves no successful paste marker",async()=>{
  const host=photoshop({failMask:true});
  host.ps.app.activeDocument=host.other;
  await assert.rejects(host.edit.paste({},host.snapshot),/mock mask failure/);
  assert.deepEqual(host.effects.at(-1),["history",5,false]);
  assert.deepEqual(host.releases,["mask","selection"]);
  assert.equal(host.ps.app.activeDocument,host.other);
  assert.doesNotMatch(host.layer.name,/#test/);
});
