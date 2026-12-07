const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');const fs=require('node:fs');
function fixture(width=8192,height=4096,fail=false){
 const sizes=[],calls=[];const previous={id:1};
 const doc={id:2,width,height,async flatten(){calls.push('flatten');},closeWithoutSaving(){calls.push('close');}};
 const ps={app:{documents:[previous],activeDocument:previous,async open(){return doc;}},core:{async executeAsModal(fn){await fn({hostControl:{async registerAutoCloseDocument(){}}});}},imaging:{async getPixels(o){sizes.push(o.targetSize);return{imageData:{dispose(){calls.push('dispose');}}};},async encodeImageData(){if(fail)throw new Error('encode');return sizes.length===1?'a'.repeat(6400000):'abcd';}}};
 const sandbox={module:{exports:{}},require(){return ps;}};vm.runInNewContext(fs.readFileSync(require.resolve('../plugin/image-files'),'utf8'),sandbox);
 return{jpeg:sandbox.module.exports.jpeg,sizes,calls,ps,previous};
}
test('8K input is bounded then reduced for 4.7MB, without resizing source; all buffers disposed',async()=>{
 const f=fixture();assert.equal(await f.jpeg({},4096,4700000,true),'abcd');assert.equal(f.sizes[0].width,4096);assert.equal(f.sizes[0].height,2048);assert.equal(f.sizes[1].width,3072);assert.equal(f.calls.filter(c=>c==='dispose').length,2);assert.ok(f.calls.includes('flatten'));assert.ok(f.calls.includes('close'));assert.equal(f.ps.app.activeDocument,f.previous);
});
test('ratio failure and encoder failure close only the temporary document',async()=>{
 const f=fixture(5000,1000);await assert.rejects(f.jpeg({},4096,4700000,true),/宽高比/);assert.ok(f.calls.includes('close'));
 const g=fixture(100,100,true);await assert.rejects(g.jpeg({},4096,4700000,true),/encode/);assert.ok(g.calls.includes('dispose'));assert.ok(g.calls.includes('close'));
});

test('native clipboard fallback creates only a temporary document and restores previous document',async()=>{
 const calls=[];const previous={id:1};let deleted=false;
 const file={async delete(){deleted=true;}};
 const doc={id:2,async paste(){calls.push('paste');},async revealAll(){calls.push('reveal');},saveAs:{async png(f){assert.equal(f,file);calls.push('save');}},closeWithoutSaving(){calls.push('close');}};
 const documents=[previous];documents.add=async()=>doc;
 const ps={app:{documents,activeDocument:previous},core:{async executeAsModal(fn){await fn({hostControl:{async registerAutoCloseDocument(id){assert.equal(id,2);}}});}}};
 const sandbox={module:{exports:{}},require(name){return name==='photoshop'?ps:{storage:{localFileSystem:{async getTemporaryFolder(){return{async createFile(){return file;}};}}}};}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../plugin/image-files'),'utf8'),sandbox);
 assert.equal(await sandbox.module.exports.pasteClipboard(),file);assert.deepEqual(calls,['paste','reveal','save','close']);assert.equal(ps.app.activeDocument,previous);assert.equal(deleted,false);
});
test('undefined native paste failures report the failed stage instead of undefined',async()=>{
 const previous={id:1};const doc={id:2,async paste(){throw undefined;},closeWithoutSaving(){}};
 const documents=[previous];documents.add=async()=>doc;
 const ps={app:{documents,activeDocument:previous},core:{async executeAsModal(fn){await fn({hostControl:{async registerAutoCloseDocument(){}}});}}};
 const sandbox={module:{exports:{}},require(name){return name==='photoshop'?ps:{storage:{localFileSystem:{}}};}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../plugin/image-files'),'utf8'),sandbox);
 await assert.rejects(sandbox.module.exports.pasteClipboard(),/粘贴截图.*剪贴板可能没有可用的图像数据/);
 assert.equal(ps.app.activeDocument,previous);
});
test('JPG is read directly, while WebP is converted by Photoshop to PNG',async()=>{
 const jpeg=new Uint8Array([255,216,255,217]);const png=new Uint8Array([137,80,78,71,13,10,26,10]);
 let opened=0,closed=0,deleted=0,converted=0;
 const previous={id:1};const documents=[previous];
 const document={id:2,width:200,height:100,mode:'cmyk',async changeMode(mode){assert.equal(mode,'rgb');converted++;},saveAs:{async png(file){file.bytes=png;}},closeWithoutSaving(){closed++;}};
 const ps={app:{documents,activeDocument:previous,async open(){opened++;return document;}},constants:{DocumentMode:{RGB:'rgb'},ChangeMode:{RGB:'rgb'}},core:{async executeAsModal(fn){await fn({hostControl:{async registerAutoCloseDocument(){}}});}}};
 const storage={formats:{binary:'binary'},localFileSystem:{async getTemporaryFolder(){return{async createFile(){return{async getMetadata(){return{size:png.length};},async read(){return png;},async delete(){deleted++;}};}};}}};
 const sandbox={module:{exports:{}},require(name){if(name==='photoshop')return ps;if(name==='uxp')return{storage};if(name==='./core.js')return require('../plugin/core.js');throw new Error(name);}};
 vm.runInNewContext(fs.readFileSync(require.resolve('../plugin/image-files'),'utf8'),sandbox);
 const api=sandbox.module.exports;
 assert.ok(api.INPUT_EXTENSIONS.includes('jpg'));assert.ok(api.INPUT_EXTENSIONS.includes('webp'));
 const direct=await api.readInput({name:'photo.JPG',async getMetadata(){return{size:jpeg.length};},async read(){return jpeg;}});
 assert.deepEqual(Array.from(direct),Array.from(jpeg));assert.equal(opened,0);
 const result=await api.readInput({name:'photo.webp'});
 assert.deepEqual(Array.from(result),Array.from(png));assert.equal(opened,1);assert.equal(closed,1);assert.equal(converted,1);assert.equal(deleted,1);assert.equal(ps.app.activeDocument,previous);
});
