"use strict";

const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const root=path.resolve(__dirname,"../plugin");
const html=fs.readFileSync(path.join(root,"index.html"),"utf8");
const styles=fs.readFileSync(path.join(root,"styles.css"),"utf8");
const manifest=require("../plugin/manifest.json");

test("panel keeps its original direct-service identity, permissions and three independent local key inputs",()=>{
  assert.equal(manifest.id,"ark-canvas-7e942a61");
  assert.deepEqual(manifest.entrypoints.map(e=>e.id),["arkCanvas"]);
  assert.deepEqual(manifest.requiredPermissions.network.domains.slice().sort(),[
    "https://ark.cn-beijing.volces.com","https://openapi.cv.volces.com",
    "https://www.runninghub.cn","https://rh-images-tos.xiaoyaoyou.com","https://api.github.com",
    "https://*.myqcloud.com","https://*.tos-cn-beijing.volces.com"
  ].sort());
  assert.deepEqual([...html.matchAll(/<sp-textfield id="([^"]+)"[^>]*type="password"/g)].map(m=>m[1]),["apiKey","cvKey","rhKey"]);
  assert.deepEqual(Object.keys(require("../plugin/runninghub.js").APPS),["kandinsky","zimage","flux","img2img","inpaint"]);
  assert.equal(require("../plugin/config.js").fixedInput({model:"unused"}).family,"5.5");
  assert.ok(html.includes("AYU·"+manifest.version));
  assert.doesNotMatch(html+styles,/(?:editPrev|editNext|editChoices|editModelRow|runPrice|runCost|点数|电量|计费|本机原图|重试贴回)/);
});

test("host element ids, progress controls, writable defaults and both icon themes ship together",()=>{
  const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(ids.length,new Set(ids).size);
  for(const id of ["run","advancedRun","ratioBar","ratioMenu","maskDialog","promptDialog","cleanupPanel"])assert.ok(ids.includes(id));
  for(const [key,value] of [["blendPercent",10],["advancedBlendPercent",10],["inpaintBlendPercent",40]]){
    assert.match(html,new RegExp('<sp-slider id="'+key+'"[^>]*value="'+value+'"'));
  }
  for(const theme of ["light","dark"]){
    for(const icon of ["check","chevron-down","clock","file","hi","more","place","plus","save","trash"]){
      const image=fs.readFileSync(path.join(root,"icons","ui-"+icon+"-"+theme+".png"));
      assert.equal(image.subarray(0,8).toString("hex"),"89504e470d0a1a0a");
      assert.ok(image.readUInt32BE(16)>0 && image.readUInt32BE(20)>0);
    }
  }
  assert.equal(styles.split("#ratioBar,#ratioMenu{").length,2);
  assert.match(styles,/\.uiIconButton\.trashArmed/);
});

test("trash expires after four seconds even when a host defers its timer, stale callbacks cannot delete",async()=>{
  let time=500,removed=0;
  const callbacks=[],module={exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(root,"session-results.js"),"utf8"),{
    module,Date:{now:()=>time},setTimeout(fn,ms){assert.equal(ms,4000);callbacks.push(fn);return callbacks.length;},clearTimeout(){}
  });
  const element=()=>({style:{},setAttribute(k,v){this[k]=v;},appendChild(){},addEventListener(k,fn){this[k]=fn;}});
  const seen=new Map();
  const document={createElement:element,addEventListener(){},getElementById(id){
    if(!seen.has(id))seen.set(id,element());
    return seen.get(id);
  }};
  const ui=require("../plugin/panel-ui.js").create(document);
  const entry={resultRow:element(),preview:element(),card:element()};
  const cleanup=module.exports.mount({document,ui,history:[entry],isBusy:()=>false,isProtected:()=>false,
    guarded:fn=>fn(),remove:async()=>{removed++;},closeTools(){},status(){throw Error("no popup");}});
  cleanup.bind(entry);
  const trash=entry.trash;
  trash.click();time+=4000;trash.click();
  assert.equal(removed,0);
  assert.equal(trash["aria-pressed"],"true");
  callbacks[0]();
  assert.equal(trash["aria-pressed"],"true");
  callbacks[1]();
  assert.equal(trash["aria-pressed"],"false");
  trash.click();time+=3999;await trash.click();
  assert.equal(removed,1);
  callbacks[2]();assert.equal(removed,1);
});
