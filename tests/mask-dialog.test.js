"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm");
const masks=require("../plugin/mask-editor.js");
const code=fs.readFileSync(require.resolve("../plugin/mask-dialog.js"),"utf8");

function host({unavailable=false}={}){
  let n=0;
  const jobs=new Map(),called=[],els=[];
  const flush=()=>{for(const [k,f] of jobs){jobs.delete(k);f();}};
  function node(tag){
    const children=[],handlers={};
    const e={style:{},tag,children,handlers,setAttribute(k,v){this[k]=v;},
      addEventListener(k,f){handlers[k]=f;},emit(k,v={}){handlers[k](v);},
      appendChild(a){children.push(a);},removeChild(a){children.splice(children.indexOf(a),1);},
      get firstChild(){return children[0];},
      getBoundingClientRect(){return {left:25,top:55,width:600,height:400};},
      set src(value){this.image=value;if(value)called.push(value);},get src(){return this.image;}
    };
    els.push(e);return e;
  }
  const dialog=node("dialog");
  dialog.uxpShowModal=options=>{
    if(unavailable)throw Error("host unavailable");
    dialog.options=options;
    return new Promise(r=>{dialog.close=r;});
  };
  const doc={getElementById(id){assert.equal(id,"maskDialog");return dialog;},createElement:node};
  const m={exports:{}};
  vm.runInNewContext(code,{module:m,require:id=>require("../plugin/"+id),setTimeout(fn){jobs.set(++n,fn);return n;},clearTimeout(id){jobs.delete(id);}});
  const find=cls=>els.find(e=>e.className===cls);
  const button=t=>els.find(e=>e.textContent===t);
  const draw=(points)=>{
    const hit=find("mdHit");
    const event=([x,y])=>({clientX:25+x*600,clientY:55+y*400,pointerId:1,button:0});
    hit.emit("pointerdown",event(points[0]));
    for(const p of points.slice(1))hit.emit("pointermove",event(p));
    hit.emit("pointerup",event(points[points.length-1]));
  };
  return {els,dialog,jobs,button,find,called,draw,flush,open:(strokes,width=1200,height=800)=>m.exports.edit({document:doc,width,height,image:"data:image/png;base64,example",strokes})};
}

test("UXP can measure a positive workspace before resolving percentages, including the reported 3000 x 2018 input",async()=>{
  for(const [width,height] of [[3000,2018],[2018,3000],[3000,188],[800,800]]){
    const h=host(),pending=h.open([],width,height);
    const well=h.find("mdWell"),root=h.find("mdRoot"),frame=h.find("mdFrame");
    const pixels=e=>{assert.match(e,/^\d+px$/);return parseInt(e,10);};
    assert.equal(pixels(well.style.height),pixels(well.style.minHeight));
    assert.ok(pixels(well.style.height)>=400);
    assert.ok(pixels(root.style.minHeight)>=pixels(well.style.height)+110);
    assert.ok(pixels(root.style.height)<=h.dialog.options.size.height);
    const fw=pixels(frame.style.width),fh=pixels(frame.style.height);
    assert.ok(fw>0 && fh>0 && fw<=h.dialog.options.size.width-28 && fh<=pixels(well.style.height));
    assert.ok(Math.abs(fw*height-fh*width)<=Math.max(width,height));
    for(const layer of h.els.filter(e=>e.className==="mdLayer"||e.className==="mdHit")){
      assert.equal(pixels(layer.style.width),fw);assert.equal(pixels(layer.style.height),fh);
    }
    h.button("取消").emit("click");await pending;
  }
});

test("modal uses fixed nodes, coalesces painting, honours eraser, undo/redo, clear and releases work",async()=>{
  const h=host(),pending=h.open([]);
  const count=h.els.length;
  assert.equal(h.button("保存蒙版").disabled,true);
  h.flush();h.called.length=0;
  h.draw(Array.from({length:1500},(_,i)=>[.2+.6*i/1499,.5]));
  assert.equal(h.jobs.size,0);
  assert.equal(h.els.length,count);
  h.flush();
  assert.ok(h.called.length>=2 && h.called.length<50);
  assert.equal(h.els.some(e=>e.tag==="canvas"),false);
  const image=h.els.filter(e=>e.tag==="img")[1];
  const upng=require("../plugin/vendor/upng.js");
  function pixel(x,y) {
    const bytes=new Uint8Array(Buffer.from(image.src.split(",")[1],"base64"));
    const png=upng.decode(bytes.buffer),rgba=new Uint8Array(upng.toRGBA8(png)[0]);
    const pos=(Math.floor(y*png.height)*png.width+Math.floor(x*png.width))*4;
    return [...rgba.slice(pos,pos+4)];
  }
  assert.deepEqual(pixel(.77,.5),[255,76,72,145]);
  assert.equal(pixel(.77,.7)[3],0);
  h.button("橡皮擦").emit("click");
  h.draw([[.5,.4],[.5,.6]]);
  h.button("清空").emit("click");assert.ok(h.button("保存蒙版").disabled);
  h.button("撤销").emit("click");h.button("重做").emit("click");assert.ok(h.button("保存蒙版").disabled);
  h.button("撤销").emit("click");h.button("撤销").emit("click");h.button("重做").emit("click");
  h.button("黑白预览").emit("click");
  assert.equal(h.els.find(e=>e.tag==="img").style.display,"none");
  assert.deepEqual(pixel(.77,.5),[0,0,0,255]);
  assert.deepEqual(pixel(.5,.5),[255,255,255,255]);
  h.button("保存蒙版").emit("click");
  const result=await pending;
  assert.equal(result.length,2);assert.ok(result[0].points.length<750);
  assert.equal(result[1].erase,true);
  const gray=masks.gray(1200,800,result);
  assert.equal(gray[400*1200+600],255);
  assert.equal(gray[400*1200+310],0);
  assert.equal(h.jobs.size,0);assert.equal(h.dialog.children.length,0);
  assert.ok(h.els.filter(e=>e.tag==="img").every(e=>!e.src));
});
test("redraw updates one preview and closing without save never mutates existing strokes",async()=>{
  const saved=Object.freeze([Object.freeze({size:12,points:[{x:.4,y:.6}]})]);
  const h=host(),promise=h.open(saved);
  h.flush();
  const overlay=h.els.filter(e=>e.tag==="img")[1];
  assert.match(overlay.src,/^data:image\/png;base64,/);
  const before=overlay.src;
  h.button("黑白预览").emit("click");h.flush();assert.notEqual(overlay.src,before);
  h.button("清空").emit("click");h.draw([[.25,.5]]);h.dialog.close("reasonCanceled");
  assert.equal(await promise,null);
  assert.equal(saved[0].points[0].x,.4);
  assert.equal(h.dialog.children.length,0);assert.equal(h.jobs.size,0);
});
test("failed dialog startup and invalid sources release all previews and never save",async()=>{
  const h=host({unavailable:true});
  await assert.rejects(h.open([]),/host unavailable/);
  assert.equal(h.jobs.size,0);assert.equal(h.dialog.children.length,0);
  const k=host(),promise=k.open([]);
  k.draw([[.3,.5]]);k.els.find(e=>e.tag==="img").emit("error");
  assert.ok(k.button("保存蒙版").disabled);
  k.button("取消").emit("click");
  assert.equal(await promise,null);assert.equal(k.jobs.size,0);
});
