"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const mask=require("../plugin/mask-editor.js");
const UPNG=require("../plugin/vendor/upng.js");

const dot=(x,y,size,erase=false)=>({size,points:[{x,y}],erase});
const horizontal={size:30,points:[{x:.07,y:.5},{x:.93,y:.5}]};
const vertical={size:30,points:[{x:.5,y:0},{x:.5,y:1}]};
const eraser={size:6,points:[{x:.2,y:.1},{x:.2,y:.8}],erase:true};

test("each horizontal, vertical, diagonal and single-click brush span covers exactly the rounded segment",()=>{
  const w=65,h=43,size=18,r=size*h/200;
  for(const [a,b] of [
    [{x:0,y:0},{x:1,y:1}],
    [{x:.88,y:.09},{x:.04,y:.78}],
    [{x:.17,y:.66},{x:.21,y:.23}],
    [{x:.33,y:.77},{x:.33,y:.12}],
    [{x:.92,y:.28},{x:.16,y:.28}],
    [{x:.81,y:.42},{x:.81,y:.42}]
  ]) {
    const g=mask.gray(w,h,[{size,points:[a,b]}]);
    const x0=a.x*(w-1),y0=a.y*(h-1),dx=b.x*(w-1)-x0,dy=b.y*(h-1)-y0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++) {
      const t=Math.max(0,Math.min(1,((x-x0)*dx+(y-y0)*dy)/(dx*dx+dy*dy||1)));
      const inside=Math.hypot(x-x0-dx*t,y-y0-dy*t)<=r+1e-7;
      assert.equal(g[y*w+x],inside?0:255);
    }
  }
  assert.ok(mask.gray(16,16,[dot(.5,.5,1)]).includes(0));
});

test("live preview, undo replay and saved mask agree after erasing and painting over an erasure",()=>{
  const w=201,h=201,draw=[horizontal,eraser,dot(.2,.5,2)];
  const live=mask.gray(w,h,[]);
  for(const stroke of draw) {
    stroke.points.forEach((p,i)=>mask.stampSegment(live,w,h,stroke.points[i-1],p,stroke.size,stroke.erase));
  }
  assert.deepEqual(live,mask.gray(w,h,draw));
  assert.equal(live[100*w+40],0);
  assert.equal(live[111*w+40],255);
  assert.equal(mask.gray(w,h,draw.slice(0,-1))[100*w+40],255);
  assert.equal(mask.gray(w,h,[eraser,horizontal])[100*w+40],0);
  assert.ok(mask.gray(w,h,[horizontal,{...horizontal,erase:true}]).every(v=>v===255));
});

test("upload is a lossless 8-bit grayscale PNG and overlay is an independent 1-bit indexed PNG",()=>{
  const w=75,h=53,draw=[horizontal,eraser],g=mask.gray(w,h,draw);
  const image=mask.encodeGray(w,h,g);
  const overlay=mask.encodeOverlay(w,h,g,[45,142,255,128]);
  assert.deepEqual([...image.slice(24,26)],[8,0]);
  assert.deepEqual([...overlay.slice(24,26)],[1,3]);
  assert.deepEqual(mask.encode(image,draw),image);
  const uploadPixels=new Uint8Array(UPNG.toRGBA8(UPNG.decode(image.buffer))[0]);
  const overlayPixels=new Uint8Array(UPNG.toRGBA8(UPNG.decode(overlay.buffer))[0]);
  for(let i=0;i<w*h;i++) {
    assert.deepEqual([...uploadPixels.slice(4*i,4*i+4)],[g[i],g[i],g[i],255]);
    assert.equal(overlayPixels[4*i+3],g[i]===0?128:0);
    if(g[i]===0)assert.deepEqual([...overlayPixels.slice(4*i,4*i+3)],[45,142,255]);
  }
  assert.deepEqual(g,mask.gray(w,h,draw));
});

test("inward feathering handles selection borders, intersections, eraser holes and fine brush marks",()=>{
  const w=401,h=401,draw=[horizontal,vertical,eraser,dot(.1,.1,1)];
  const hard=mask.prepareAlpha(w,h,draw,0)(0,h),soft=mask.prepareAlpha(w,h,draw,50)(0,h);
  const g=mask.gray(w,h,draw);
  for(let i=0;i<g.length;i++) {
    assert.equal(hard[i],255-g[i]);
    assert.ok(soft[i]<=hard[i]);
  }
  assert.equal(soft[40*w+40],255);
  assert.equal(hard[200],255);
  assert.equal(soft[200],0);
  assert.equal(soft[(h-1)*w+200],0);
  assert.equal(soft[200*w+200],255);
  assert.equal(soft[200*w+80],0);
  const ramp=soft.slice(200*w+93,200*w+129);
  assert.ok(ramp[0]<20&&ramp.at(-1)===255);
  assert.ok(new Set(ramp).size>8);
  for(let i=1;i<ramp.length;i++)assert.ok(ramp[i]>=ramp[i-1]);
});

test("large selection tiles stay mapped to the workflow PNG without replaying or retaining mutable strokes",()=>{
  const w=4500,h=300;
  const {width,height}=mask.frame(w,h);
  assert.deepEqual([width,height],[3000,200]);
  const strokes=[horizontal,vertical,eraser];
  const g=mask.gray(width,height,strokes);
  const hard=mask.prepareAlpha(w,h,strokes,0),soft=mask.prepareAlpha(w,h,strokes,45);
  strokes.length=0;
  const joined=soft(0,h);
  assert.ok(joined.some(v=>v>0&&v<255));
  for(let row=0;row<h;row+=17) {
    const n=Math.min(17,h-row),hardTile=hard(row,n),softTile=soft(row,n);
    assert.deepEqual(softTile,joined.subarray(row*w,(row+n)*w));
    for(let i=0;i<n*w;i++) {
      const x=Math.floor((i%w+.5)*width/w);
      const y=Math.floor((row+Math.floor(i/w)+.5)*height/h);
      assert.equal(hardTile[i],255-g[y*width+x]);
      assert.ok(softTile[i]<=hardTile[i]);
    }
  }
  const saved=soft(150,1);
  soft(150,1).fill(0);
  assert.deepEqual(soft(150,1),saved);
});

test("bad raster sizes and invalid tile boundaries cannot return malformed data",()=>{
  assert.throws(()=>mask.gray(4000,4000,[]),/尺寸/);
  assert.throws(()=>mask.encodeGray(15,9,new Uint8Array(5)),/像素/);
  assert.throws(()=>mask.frame(0,5),/尺寸/);
  assert.throws(()=>mask.prepareAlpha(32,32,[],35)(31,2),/范围/);
});
