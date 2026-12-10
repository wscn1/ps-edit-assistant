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
    assert.deepEqual(JSON.parse(calls[1].options.body).nodeInfoList,[{nodeId:"136",fieldName:"image",fieldValue:"openapi/f.png"},{nodeId:"18",fieldName:"lora_name",fieldValue:"Details slider_copy_000000700.safetensors"}]);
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


test("FLUX image-to-image sends count and LoRA in one workflow invocation",async()=>{
 const original=global.fetch,calls=[];
 try {
  global.fetch=async(url,options)=>{calls.push({url,options});return response({taskId:"batch",status:"QUEUED"});};
  await rh.submit("key","img2img","input.png",{amount:3,loraName:"Custom.safetensors",denoise:0.42});
  assert.equal(calls.length,1);
  assert.match(calls[0].url,/2094665887809892353$/);
  assert.deepEqual(JSON.parse(calls[0].options.body).nodeInfoList,[
   {nodeId:"13",fieldName:"image",fieldValue:"input.png"},
   {nodeId:"12",fieldName:"lora_name",fieldValue:"Custom.safetensors"},
   {nodeId:"18",fieldName:"amount",fieldValue:3},
   {nodeId:"1",fieldName:"denoise",fieldValue:0.42}
  ]);
  for(const amount of [0,5,1.5,NaN])await assert.rejects(rh.submit("key","img2img","input.png",{amount}),/数量/);
  for(const denoise of [0,1.01,NaN])await assert.rejects(rh.submit("key","img2img","input.png",{denoise}),/降噪/);
  assert.equal(calls.length,1);
  assert.equal(rh.workflowNodes(rh.app("img2img"),"input.png").find(n=>n.nodeId==="1").fieldValue,0.67);
  const upscale=rh.workflowNodes(rh.app("flux"),"input.png",{loraName:"Car.safetensors"});
  assert.equal(upscale.find(n=>n.nodeId==="18").fieldValue,"Car.safetensors");
  assert.ok(!upscale.some(n=>n.nodeId==="106"));
 }finally{global.fetch=original;}
});

test("batch downloads are ordered and resume after partial failure without duplicate saved images",async()=>{
 const original=global.fetch,seen=[],downloads=[],completed=new Set();let fail=true;
 const items=[1,2,3].map(n=>({nodeId:"3",outputType:"png",url:"https://rh-123.cos.ap-beijing.myqcloud.com/"+n+".png"}));
 try {
  global.fetch=async(url)=>{
   if(url.endsWith("/query"))return response({status:"SUCCESS",results:[{...items[0],nodeId:"preview"},...items]});
   downloads.push(url);
   if(fail && url.endsWith("2.png"))throw new Error("offline");
   return response(null);
  };
  const receive=async(image,index,total)=>{seen.push(index);assert.equal(total,3);assert.deepEqual(image.bytes,png);};
  await assert.rejects(rh.query("key","batch","img2img",null,receive,completed),/网络/);
  assert.deepEqual(seen,[0]);assert.deepEqual([...completed],[0]);
  fail=false;
  await rh.query("key","batch","img2img",null,receive,completed);
  assert.deepEqual(seen,[0,1,2]);
  assert.equal(downloads.filter(url=>url.endsWith("1.png")).length,1);
 }finally{global.fetch=original;}
});
