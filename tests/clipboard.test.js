const {test}=require('node:test');const assert=require('node:assert/strict');const clipboard=require('../plugin/clipboard');
const png=new Uint8Array([137,80,78,71,13,10,26,10]);
test('clipboard accepts UXP MIME map bytes, data URL and modern clipboard blobs',async()=>{
 assert.deepEqual(await clipboard.extract({'image/png':png}),png);
 assert.deepEqual(await clipboard.extract({'image/png':'data:image/png;base64,iVBORw0KGgo='}),png);
 assert.deepEqual(await clipboard.extract([{types:['image/png'],async getType(){return{async arrayBuffer(){return png.buffer;}};}}]),png);
});
test('text and missing images are distinguished; malformed images rejected',async()=>{
 assert.equal(await clipboard.extract({'text/plain':'hello'}),null);assert.ok(clipboard.hasText({'text/plain':'hello'}));assert.equal(clipboard.hasText(null),false);
 await assert.rejects(clipboard.extract({'image/png':new Uint8Array([1,2,3])}));
});
