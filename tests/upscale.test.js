const {test}=require('node:test');
const assert=require('node:assert/strict');
const api=require('../plugin/upscale');
function xhr(payload,status=200,event='load') { const seen={};return{seen,factory:()=>({status,responseText:JSON.stringify(payload),open(method,url){seen.url=url;},setRequestHeader(k,v){seen[k]=v;},send(body){seen.body=JSON.parse(body);this['on'+event]();}})}; }
test('validates detail, resolution and 4.7MB limit before submit',()=>{
 assert.equal(api.body('abcd','8k',35).scale,35);
 for(const [res,detail] of [['2k',35],['4k',-1],['4k',101],['4k',3.5]])assert.throws(()=>api.body('a',res,detail));
 assert.throws(()=>api.body('a'.repeat(6266668),'4k',35));
});
test('uses CV bearer endpoint and extracts exact task id',async()=>{
 const f=xhr({code:10000,data:{task_id:'123'}});assert.equal(await api.submit('secret',api.body('abcd','4k',35),f.factory),'123');
 assert.match(f.seen.url,/openapi.cv.volces.com\/api\/common\/v3\/submit_task_v2$/);assert.equal(f.seen.Authorization,'Bearer secret');assert.equal(f.seen.body.req_key,'jimeng_i2i_seed3_tilesr_cvtob');
});
test('query handles queued, done and terminal statuses; requests base64',async()=>{
 for(const status of ['in_queue','generating'])assert.equal(await api.query('key','123',xhr({code:10000,data:{status}}).factory),null);
 const f=xhr({code:10000,data:{status:'done',binary_data_base64:['iVBORw0KGgo=']}});const result=await api.query('key','123',f.factory);assert.equal(result.type,'png');assert.equal(JSON.parse(f.seen.body.req_json).return_url,false);
 for(const status of ['expired','not_found'])await assert.rejects(api.query('key','123',xhr({code:10000,data:{status}}).factory),e=>e.terminal);
});
test('checks business error before done; never accepts error payload or URL-only result',async()=>{
 await assert.rejects(api.query('key','123',xhr({code:50413,data:{status:'done',binary_data_base64:['iVBORw0KGgo=']}}).factory),/50413/);
 await assert.rejects(api.query('key','123',xhr({code:10000,data:{status:'done',image_urls:['https://example.com']}}).factory),/Base64/);
 await assert.rejects(api.submit('key',{},xhr({},0,'timeout').factory),/不会自动重新提交/);
});
