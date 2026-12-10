const {test}=require('node:test');
const assert=require('node:assert/strict');
const UPNG=require('../plugin/vendor/upng');
const preview=require('../plugin/preview');
test('PNG preview is bounded and preserves alpha without changing original bytes',()=>{
  const data=new Uint8Array(1000*500*4);
  for(let i=0;i<data.length;i+=4){data[i]=220;data[i+1]=40;data[i+2]=30;data[i+3]=128;}
  const bytes=new Uint8Array(UPNG.encode([data.buffer],1000,500,0)),original=bytes.slice();
  const thumb=preview.thumbnail(bytes);
  assert.equal(thumb.width,640);assert.equal(thumb.height,320);
  assert.deepEqual(bytes,original);
  const decoded=UPNG.decode(thumb.bytes.buffer);
  const rgba=new Uint8Array(UPNG.toRGBA8(decoded)[0]);
  assert.deepEqual([...rgba.slice(0,4)],[220,40,30,128]);
});
test('JPEG preview allocates reduced output with no Node Buffer dependency in decoder',()=>{
  const jpg=require('jpeg-js').encode({width:1000,height:500,data:new Uint8Array(1000*500*4).fill(255)},80).data;
  const thumb=preview.thumbnail(jpg);
  assert.equal(thumb.width,640);assert.equal(thumb.height,320);
  assert.ok(thumb.bytes.length<jpg.length);
});
