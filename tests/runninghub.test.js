const {test}=require("node:test");
const assert=require("node:assert/strict");
const rh=require("../plugin/runninghub.js");

const png=new Uint8Array([137,80,78,71,13,10,26,10]);
function response(body,headers={}) {return {ok:true,status:200,headers:{get(name){return headers[name]||null;}},async json(){return body;},async arrayBuffer(){return png.buffer;}};}

test("Kandinsky uses its own RunningHub application and uploaded fileName",async()=>{
  const original=global.fetch, calls=[];
  try {
    global.fetch=async(url,options)=>{calls.push({url,options});return calls.length===1?response({code:0,data:{fileName:"openapi/input.png"}}):response({taskId:"123",status:"QUEUED"});};
    const fileName=await rh.upload("rh-key",png,"png");
    assert.equal(fileName,"openapi/input.png");
    const taskId=await rh.submit("rh-key","kandinsky",fileName);
    assert.equal(taskId,"123");
    assert.match(calls[0].url,/runninghub\.cn\/openapi\/v2\/media\/upload\/binary$/);
    assert.equal(calls[0].options.headers.Authorization,"Bearer rh-key");
    assert.ok(calls[0].options.body.get("file"));
    assert.match(calls[1].url,/\/run\/ai-app\/2127567272897241089$/);
    assert.deepEqual(JSON.parse(calls[1].options.body).nodeInfoList,[{nodeId:"1",fieldName:"image",fieldValue:fileName}]);
  } finally {global.fetch=original;}
});

test("Z-Image and FLUX submit their own workflow routes and image nodes",async()=>{
  const original=global.fetch,calls=[];
  try {
    global.fetch=async(url,options)=>{calls.push({url,options});return response({taskId:"123",status:"QUEUED"});};
    await rh.submit("rh-key","zimage","openapi/z.png");
    await rh.submit("rh-key","flux","openapi/f.png");
    assert.match(calls[0].url,/\/run\/workflow\/2090648367851466753$/);
    assert.match(calls[1].url,/\/run\/workflow\/2068164749141037057$/);
    assert.deepEqual(JSON.parse(calls[0].options.body).nodeInfoList,[{nodeId:"51",fieldName:"image",fieldValue:"openapi/z.png"}]);
    assert.deepEqual(JSON.parse(calls[1].options.body).nodeInfoList,[{nodeId:"136",fieldName:"image",fieldValue:"openapi/f.png"}]);
  } finally {global.fetch=original;}
});

test("inpainting sends source, painted mask, prompt, denoise and selected LoRA filename",async()=>{
  const original=global.fetch,calls=[];
  try {
    global.fetch=async(url,options)=>{calls.push({url,options});return response({taskId:"inpaint-1",status:"QUEUED"});};
    await rh.submit("rh-key","inpaint","openapi/source.png",{maskFileName:"openapi/mask.png",prompt:"修复车身",denoise:0.4,loraName:"Custom detail.safetensors",useLora:true});
    assert.match(calls[0].url,/\/run\/workflow\/2129751681347973122$/);
    assert.deepEqual(JSON.parse(calls[0].options.body).nodeInfoList,[
      {nodeId:"36",fieldName:"image",fieldValue:"openapi/source.png"},
      {nodeId:"22",fieldName:"image",fieldValue:"openapi/mask.png"},
      {nodeId:"13",fieldName:"text",fieldValue:"修复车身"},
      {nodeId:"34",fieldName:"value",fieldValue:0.4},
      {nodeId:"12",fieldName:"lora_name",fieldValue:"Custom detail.safetensors"},
      {nodeId:"26",fieldName:"select",fieldValue:1}
    ]);
    await rh.submit("rh-key","inpaint","openapi/source.png",{maskFileName:"openapi/mask.png",prompt:"修复",denoise:0.4,loraName:"",useLora:false});
    assert.equal(JSON.parse(calls[1].options.body).nodeInfoList.at(-1).fieldValue,2);
    assert.equal(JSON.parse(calls[1].options.body).nodeInfoList.at(-2).fieldValue,"Details slider_copy_000000700.safetensors");
  } finally {global.fetch=original;}
});

test("inpainting rejects missing mask, invalid denoise and LoRA path before request",async()=>{
  await assert.rejects(rh.submit("k","inpaint","source",{prompt:"test",denoise:.4,loraName:"x.safetensors"}),/蒙版/);
  await assert.rejects(rh.submit("k","inpaint","source",{maskFileName:"mask",prompt:"test",denoise:1.1,loraName:"x.safetensors"}),/降噪/);
  await assert.rejects(rh.submit("k","inpaint","source",{maskFileName:"mask",prompt:"test",denoise:.4,loraName:"../x.safetensors"}),/LoRA/);
});

test("completed task downloads the image without forwarding the API key",async()=>{
  const original=global.fetch,calls=[];
  try {
    global.fetch=async(url,options)=>{calls.push({url,options});return calls.length===1?response({status:"SUCCESS",results:[{nodeId:"9",outputType:"png",url:"https://rh-images-123.cos.ap-beijing.myqcloud.com/output.png"}]}):response(null,{"content-length":"8"});};
    const result=await rh.query("rh-key","123","kandinsky");
    assert.equal(result.type,"png");assert.deepEqual(result.bytes,png);
    assert.equal(calls[1].options.headers,undefined);assert.ok(calls[1].options.signal);
    assert.equal(JSON.parse(calls[0].options.body).taskId,"123");
    assert.throws(()=>rh.resultURL("https://example.com/output.png"),/允许/);
  } finally {global.fetch=original;}
});

test("workflow results use the specified SaveImage node, not a preview node",async()=>{
  const original=global.fetch,calls=[];
  try {
    global.fetch=async(url,options)=>{calls.push({url,options});return calls.length===1?response({status:"SUCCESS",results:[{nodeId:"39",outputType:"png",url:"https://rh-images-123.cos.ap-beijing.myqcloud.com/preview.png"},{nodeId:"310",outputType:"png",url:"https://rh-images-123.cos.ap-beijing.myqcloud.com/final.png"}]}):response(null,{"content-length":"8"});};
    await rh.query("rh-key","123","zimage");
    assert.match(calls[1].url,/final\.png$/);
  } finally {global.fetch=original;}
});

test("running tasks remain pending and failures stop without resubmission",async()=>{
  const original=global.fetch;
  try {
    global.fetch=async()=>response({status:"RUNNING",results:null});
    assert.equal(await rh.query("rh-key","123","kandinsky"),null);
    global.fetch=async()=>response({status:"FAILED",errorMessage:"workflow failed"});
    await assert.rejects(rh.query("rh-key","123","kandinsky"),error=>error.terminal===true);
  } finally {global.fetch=original;}
});
