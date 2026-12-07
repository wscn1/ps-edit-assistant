const {test}=require("node:test");
const assert=require("node:assert/strict");
const zlib=require("node:zlib");
const lora=require("../plugin/lora.js");
const mask=require("../plugin/mask-editor.js");

test("custom LoRA filenames persist alongside the default without duplicates",()=>{
  const memory=new Map(),store={getItem:key=>memory.get(key)||null,setItem:(key,value)=>memory.set(key,value)};
  assert.deepEqual(lora.load(store),[lora.DEFAULT]);
  lora.save(store,[lora.DEFAULT,"My model.safetensors","My model.safetensors"]);
  assert.deepEqual(lora.load(store),[lora.DEFAULT,"My model.safetensors"]);
  assert.throws(()=>lora.name("models/loras/model.safetensors"),/LoRA/);
});

test("painted black upload mask maps to white pasteback alpha only inside strokes",()=>{
  const strokes=[{size:20,points:[{x:.5,y:.5}]}];
  const image=mask.raster(40,40,strokes);
  assert.equal(image[(20*40+20)*3],0);
  assert.equal(image[0],255);
  const alpha=mask.alphaRows(40,40,strokes,20,0,40);
  assert.equal(alpha[20*40+20],255);
  assert.equal(alpha[0],0);
});
test("mask PNG is generated without opening a Photoshop document",()=>{
  const source=new Uint8Array(24);source.set([137,80,78,71,13,10,26,10]);
  source[19]=40;source[23]=40;
  const encoded=mask.encode(source,[{size:20,points:[{x:.5,y:.5}]}]);
  assert.equal(encoded[26],0); // grayscale PNG
  assert.deepEqual(mask.dimensions(encoded),{width:40,height:40});
  const idatLength=new DataView(encoded.buffer,encoded.byteOffset,encoded.byteLength).getUint32(33);
  const raw=zlib.inflateSync(encoded.subarray(41,41+idatLength));
  assert.equal(raw.length,41*40);
  assert.equal(raw[1],255);
  assert.equal(raw[20*41+1+20],0);
  const jpeg=Uint8Array.from([255,216,255,192,0,7,8,0,32,0,48]);
  assert.deepEqual(mask.dimensions(jpeg),{width:48,height:32});
  const oversized=new Uint8Array(24);oversized.set(source);oversized[18]=12;oversized[19]=28;oversized[23]=15;
  assert.deepEqual(mask.dimensions(mask.encode(oversized,[])),{width:3000,height:15});
});
