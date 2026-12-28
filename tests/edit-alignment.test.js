"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const logic=require("../plugin/edit-core.js");
const {prepare,estimate}=require("../plugin/edit-alignment.js");
const {thumbnail}=require("../plugin/preview.js");
const UPNG=require("../plugin/vendor/upng.js");

// Analytic test grid in continuous coordinates. A synthetic replacement in
// the middle must have no vote in positioning the surrounding pixels.
function field(width,height,options={}) {
  const {zoom=1,dx=0,dy=0,subject=false,pattern="normal",channels=4}=options;
  const data=new Uint8Array(width*height*channels);
  for(let j=0,k=0;j<height;j++)for(let i=0;i<width;i++){
    const x=((i+.5)/width*641-320.5-dx)/zoom,y=((j+.5)/height*513-256.5-dy)/zoom;
    let value=120+34*Math.sin(.41*x+.23*y)+28*Math.cos(.18*x-.5*y)
      +29*Math.sin(.14*y+.004*x*x)+21*Math.cos(.22*x+.003*y*y);
    if(subject && Math.abs(x)<164 && Math.abs(y)<129)value=32;
    if(pattern==="unrelated")value=127+80*Math.sin(.3*x-.48*y)*Math.cos(.23*x+.07*y);
    if(pattern==="stripe")value=128+90*Math.sin(x*.35);
    if(pattern==="blank" || (pattern==="left" && x>-220))value=128;
    data[k++]=data[k++]=data[k++]=Math.round(value);
    if(channels===4)data[k++]=pattern==="alpha"&&i===1?128:255;
  }
  return {width,height,components:channels,data};
}
const frame={width:641,height:513,percent:10,bounds:{left:43,top:77},editFit:true};

const close=(a,b,tolerance=1e-7)=>assert.ok(Math.abs(a-b)<tolerance,a+" != "+b);
const source=field(frame.width,frame.height,{channels:3});
const samples=prepare(source);

test("opaque edit alone fits odd raster sizes exactly, with no arbitrary half-pixel offset",()=>{
  for(const [width,height,w,h] of [[1921,1080,2816,1584],[1131,999,2192,1936],
      [3000,2018,2496,1680],[1294,2529,1440,2816],[1080,1921,1584,2816],[2000,2000,2048,2048]]){
    const f={...frame,width,height};
    const img={left:-13.7,top:7.91,width:w,height:h};
    const target=logic.framePlacement(img,f);
    close(target.left,43);close(target.top,77);
    close(target.scaleX*w/100,width);close(target.scaleY*h/100,height);
    const original=logic.framePlacement(img,{...f,editFit:false});
    close(original.scaleX,original.scaleY);
    close(original.left+original.width/2,43+width/2);
    close(original.top+original.height/2,77+height/2);
    if(width===1921)close(original.top,77-.28125);
  }
});
test("large aspect changes still use centred cover and ignore correction",()=>{
  const target=logic.framePlacement({left:1,top:2,width:2496,height:1664},
    {...frame,width:3000,height:2018,correction:{dx:.5,dy:.7,scale:.999}});
  close(target.scaleX,target.scaleY);close(target.left,43-13.5);close(target.top,77);
});
test("agreement around all four edges corrects slight zoom and shift with a replaced subject",()=>{
  for(const options of [{zoom:1.0013,dx:.11,dy:-.16,subject:true},{zoom:.9988},{dx:.35,dy:.42}]){
    const result=field(1282,1026,options);
    const correction=estimate(samples,result,frame);
    assert.ok(correction);
    assert.deepEqual(estimate(samples,result,frame),correction,"reusing the selection must not mutate its samples");
    const placed=logic.framePlacement({...result,left:10,top:20},{...frame,correction});
    for(const [x,y] of [[0,0],[641,0],[641,513],[0,513],[320,257]]){
      const px=(x-320.5)*(options.zoom||1)+320.5+(options.dx||0);
      const py=(y-256.5)*(options.zoom||1)+256.5+(options.dy||0);
      close(placed.left+px*placed.width/641,43+x,.1);
      close(placed.top+py*placed.height/513,77+y,.1);
    }
  }
});
test("no micro-adjustment for identical, unrelated, transparent, large-change or hard-edge requests",()=>{
  for(const opts of [{},{subject:true},{pattern:"unrelated"},{pattern:"alpha",dx:.55},{zoom:1.015},{dx:4}]){
    assert.equal(estimate(samples,field(641,513,opts),frame),null,JSON.stringify(opts));
  }
  assert.equal(estimate(samples,field(641,513,{dx:.45}),{...frame,percent:0}),null);
  assert.equal(estimate(samples,field(641,513,{dx:.45}),{...frame,width:900}),null);
  for(const pattern of ["blank","stripe","left"]){
    const ref=prepare(field(641,513,{pattern}));
    assert.equal(estimate(ref,field(641,513,{pattern,dx:.55}),frame),null,pattern);
  }
  assert.equal(prepare(field(80,77)),null);
});
test("hard edges and untrusted or excessive offsets cannot uncover the border",()=>{
  const placed={left:0,top:0,width:641,height:513};
  for(const fix of [{dx:2.2,dy:0,scale:1},{dx:0,dy:0,scale:1.01},{dx:NaN,dy:0,scale:.998}]){
    const t=logic.framePlacement(placed,{...frame,correction:fix});
    close(t.left,43);close(t.top,77);close(t.width,641);close(t.height,513);
  }
  const t=logic.framePlacement(placed,{...frame,percent:0,correction:{dx:.75,dy:-.12,scale:.999}});
  close(t.left,43);close(t.top,77);close(t.width,641);
});
test("preview inspects full decoded coordinates once without changing saved bytes or breaking thumbnails",()=>{
  const raw=field(641,513,{dx:.55});
  const png=new Uint8Array(UPNG.encode([raw.data.buffer],641,513,0)),original=png.slice();
  let correction,inspections=0;
  const thumb=thumbnail(png,90,image=>{inspections++;correction=estimate(samples,image,frame);});
  assert.equal(inspections,1);assert.ok(correction);close(correction.dx,-.55,.12);
  assert.equal(thumb.width,90);assert.deepEqual(png,original);
  assert.deepEqual(thumbnail(png,90,()=>{throw Error("optional");}).bytes,thumb.bytes);
});

function host({legacy=false,rounding=0,shifted=false,failedRead=false,fitFactor=1,stale=false,failSecond=false}={}){
  const events=[],bounds={left:43,top:77,right:684,bottom:590};
  const rect={left:4.45,top:-3.625,width:1282,height:1026};
  const layer={id:3,kind:"smart",
    get boundsNoEffects(){return {left:rect.left,top:rect.top,right:rect.left+rect.width,bottom:rect.top+rect.height};},
    async scale(sx,sy){events.push("scale");rect.width*=sx/100;rect.height=rect.height*sy/100+rounding;rect.left+=.185;rect.top-=.42;},
    async translate(dx,dy){events.push("translate");rect.left+=dx;rect.top+=dy;},
    async move(){},
    async delete(){events.push(["delete",this.id]);doc.layers=doc.layers.filter(l=>l.id!==this.id);}
  };
  const doc={id:8,width:900,height:700,mode:"rgb",activeHistoryState:{id:3},layers:[layer],activeLayers:[layer],
    selection:{solid:true,bounds,async deselect(){events.push("deselect");},async selectRectangle(b){events.push(["restore",b.left,b.top]);}}};
  const ctx={hostControl:{async suspendHistory(){return 1;},async resumeHistory(id,commit){events.push(["commit",commit]);},async registerAutoCloseDocument(){}}};
  let reads=0,places=0;
  const ps={
    app:{documents:[doc],activeDocument:doc,async open(){events.push("open");return{width:1282,height:1026,layers:[{boundsNoEffects:{left:0,top:0,right:1282,bottom:1026}}],closeWithoutSaving(){}};}},
    core:{async executeAsModal(fn){await fn(ctx);}},
    constants:{DocumentMode:{RGB:"rgb"},LayerKind:{SMARTOBJECT:"smart"},AnchorPosition:{TOPLEFT:"tl"},SelectionType:{REPLACE:"replace"},ElementPlacement:{PLACEBEFORE:"before"}},
    imaging:{
      async getPixels(){
        reads++;
        return {sourceBounds:shifted && reads===1?{...bounds,left:44,right:685}:bounds,level:0,
          imageData:{width:641,height:513,components:3,async getData(){events.push("pixels");if(failedRead)throw Error();return source.data;},dispose(){events.push("dispose");}}};
      },
      async encodeImageData(){events.push("encode");return "/9j/";},
      async createImageDataFromBuffer(bytes){assert.equal(bytes.length,641*513);return {dispose(){}};},
      async putLayerMask(o){events.push(["mask",o.targetBounds.left,o.targetBounds.top]);}
    },
    action:{async batchPlay([cmd]){
      if(cmd._obj==="placeEvent"){
        events.push("place");places++;
        if(stale)return [{}];
        if(failSecond && places===2)return [{_obj:"error"}];
        const item=Object.create(layer);
        item.id=3+places;doc.activeLayers=[item];doc.layers.unshift(item);
        const fit=Math.min(1,doc.width/1282,doc.height/1026)*fitFactor;
        rect.width=1282*fit*(cmd.width?cmd.width._value/100:1);
        rect.height=1026*fit*(cmd.height?cmd.height._value/100:1);
        rect.left=(doc.width-rect.width)/2+(cmd.offset?cmd.offset.horizontal._value:0);
        rect.top=(doc.height-rect.height)/2+(cmd.offset?cmd.offset.vertical._value:0);
        return [{}];
      }
      if(cmd._obj!=="get"||legacy)return [{}];
      const {left:x,top:y,width:w,height:h}=rect;
      return [{smartObjectMore:{transform:[x,y,x+w,y,x+w,y+h,x,y+h]}}];
    }}
  };
  const modules={photoshop:ps,uxp:{storage:{localFileSystem:{createSessionToken:()=>"local"}}},
    "./edit-core.js":logic,"./mask-editor.js":require("../plugin/mask-editor.js"),"./edit-alignment.js":{prepare,estimate}};
  const sandbox={module:{exports:{}},require:id=>modules[id]};
  vm.runInNewContext(fs.readFileSync(require.resolve("../plugin/selection-edit.js"),"utf8"),sandbox);
  return {edit:sandbox.module.exports,events,rect,ps,doc};
}

test("direct capture through smart-object paste preserves decimals; legacy fallback centres the measured canvas",async()=>{
  for(const legacy of [false,true]){
    const f=host({legacy,rounding:.37});
    const snap=await f.edit.capture(10,true);
    assert.equal(snap.captureMode,"direct");assert.ok(snap.edgeSamples);
    snap.editFit=true;
    snap.correction=estimate(snap.edgeSamples,field(1282,1026,{dx:.45,dy:-.32}),snap);
    assert.ok(snap.correction);
    await f.edit.paste({},snap);
    close(f.rect.left+f.rect.width/2,43+320.5+(legacy?0:snap.correction.dx));
    close(f.rect.top+f.rect.height/2,77+256.5+(legacy?0:snap.correction.dy));
    assert.equal(f.events.includes("scale"),legacy);
    assert.equal(f.events.includes("translate"),legacy);
    assert.equal(f.events.filter(e=>e==="place").length,1);
    assert.equal(f.events.includes("open"),legacy);
    assert.deepEqual(f.events.slice(-3),[["mask",43,77],["restore",43,77],["commit",true]]);
  }
});
test("a different initial auto-fit is measured and compensated exactly once inside one history step",async()=>{
  for(const fitFactor of [.78,1.7]){
    const f=host({fitFactor}),snap=await f.edit.capture(10,true);
    snap.editFit=true;
    snap.correction={dx:-.15,dy:.21,scale:.999,sourceWidth:1282,sourceHeight:1026};
    await f.edit.paste({},snap);
    close(f.rect.left+f.rect.width/2,43+320.5-.15);
    close(f.rect.top+f.rect.height/2,77+256.5+.21);
    close(f.rect.width,641*.999);close(f.rect.height,513*.999);
    assert.deepEqual(f.doc.layers.map(l=>l.id),[5,3]);
    assert.deepEqual(f.events.filter(e=>Array.isArray(e)&&e[0]==="delete"),[["delete",4]]);
    assert.equal(f.events.filter(e=>e==="place").length,2);
    assert.equal(f.events.filter(e=>e[0]==="commit").length,1);
    assert.ok(!f.events.includes("translate"));
  }
});
test("a stale active layer or second-place failure rolls back without deleting existing layers",async()=>{
  for(const stale of [true,false]){
    const f=host({stale,fitFactor:.75,failSecond:true}),snap=await f.edit.capture(10,true);
    snap.editFit=true;
    snap.correction={dx:-.15,dy:.21,scale:.999,sourceWidth:1282,sourceHeight:1026};
    await assert.rejects(f.edit.paste({},snap),/置入智能对象失败/);
    assert.deepEqual(f.events.at(-1),["commit",false]);
    assert.deepEqual(f.doc.layers.map(l=>l.id),[3]);
    assert.ok(!f.events.some(e=>e[0]==="delete"&&e[1]===3));
  }
});
test("a same-size but shifted crop is discarded; unavailable edge samples cannot block capture",async()=>{
  const a=host({shifted:true});
  const s=await a.edit.capture(10,true);
  assert.equal(s.captureMode,"modal");
  assert.deepEqual(a.events,["dispose","encode","pixels","dispose"]);
  const b=host({failedRead:true});
  const fallback=await b.edit.capture(10,true);
  assert.equal(fallback.image,"data:image/jpeg;base64,/9j/");assert.equal(fallback.edgeSamples,undefined);
  const c=host();
  assert.equal((await c.edit.capture(10)).edgeSamples,undefined);
  assert.ok(!c.events.includes("pixels"));
});
test("a correctly scaled cache level stays on the direct capture path",async()=>{
  const f=host();
  f.doc.width=7000;f.doc.height=5000;
  f.doc.selection.bounds={left:102,top:206,right:6102,bottom:4206};
  f.ps.imaging.getPixels=async()=>({level:1,sourceBounds:{left:51,top:103,width:3000,height:2000},
    imageData:{width:3000,height:2000,dispose(){}}});
  assert.equal((await f.edit.capture(10,true)).captureMode,"direct");
});
