const {test}=require("node:test");
const assert=require("node:assert/strict");
const lib=require("../plugin/prompt-library.js");
const draft={name:"夜景",text:"保留光影",mode:"edit",append:false};

test("catalog contains 54 standalone presets and 22 modifiers with stable IDs",()=>{
  const all=lib.presets, cars=all.filter(p=>p.car);
  assert.equal(all.length,76);
  assert.equal(new Set(all.map(p=>p.id)).size,76);
  assert.equal(all.filter(p=>p.append).length,22);
  assert.equal(cars.filter(p=>p.append).length,14);
  assert.equal(cars.length,44);
  assert.equal(all.filter(p=>lib.parameters.test(p.text)).length,3);
  assert.equal(lib.list(lib.empty(),"presets","edit","汽车商业精修").length,44);
  assert.ok(lib.list(lib.empty(),"presets","edit","胎肩花纹").some(p=>p.name==="轮胎精修"));
});
test("templates require a value, preserve literal dollar signs and deduplicate modifiers",()=>{
  const paint=lib.presets.find(p=>p.name==="车漆改色");
  assert.throws(()=>lib.fill("原文",paint," "));
  const text=lib.fill("原文",paint,"蓝色$&");
  assert.ok(text.includes("蓝色$&") && !text.includes("【"));
  const lock=lib.presets.find(p=>p.name==="锁定车型");
  const combined=lib.fill(text,lock);
  assert.equal(combined,text+"\n"+lock.text);
  assert.equal(lib.fill(combined,lock),combined);
});
test("personal items have scope, editable names and no dangling stars",()=>{
  const first=lib.save(lib.empty(),draft);
  assert.throws(()=>lib.save(first,draft),/已保存/);
  assert.equal(lib.list(first,"stars","generate").length,0);
  const edited=lib.save(first,{...first.items[0],name:"通用夜景",mode:"all"});
  assert.equal(lib.list(edited,"mine","inpaint")[0].name,"通用夜景");
  assert.deepEqual(lib.remove(edited,first.items[0].id),lib.empty());
});
test("import preserves colliding local IDs, remaps stars, ignores repeated imports and rejects invalid files",()=>{
  const local=lib.save(lib.empty(),draft);
  const incoming=JSON.stringify({...local,items:[{...local.items[0],text:"补光",extra:"never stored"}],favorites:[local.items[0].id,"p01"]});
  const result=lib.merge(local,incoming);
  assert.equal(result.items[0].text,draft.text);
  assert.notEqual(result.items[0].id,result.items[1].id);
  assert.equal(result.items[1].extra,undefined);
  assert.deepEqual(result.favorites,[local.items[0].id,result.items[1].id,"p01"]);
  assert.deepEqual(lib.merge(result,incoming),result);
  for(const bad of ["null","{}","invalid",incoming.replace("edit","unknown"),incoming.replace("p01","q01")])
    assert.throws(()=>lib.merge(local,bad));
});
test("two snapshots retain last good library after an interrupted write or damaged file",async()=>{
  const files=new Map();
  const fs={async getDataFolder(){return {
    async getEntries(){return [...files.values()];},
    async createFile(name){const f={name,async write(raw){this.raw=raw;},async read(){return this.raw;}};files.set(name,f);return f;}
  };}};
  const db=lib.repository(fs);
  const a=lib.save((await db.read()).state,draft), b=lib.star(a,"p01");
  await db.write(a); await db.write(b);
  assert.deepEqual((await lib.repository(fs).read()).state,b);
  files.get("prompts.backup.json").raw="{";
  assert.deepEqual(await lib.repository(fs).read(),{state:a,damaged:true});
  files.get("prompts.json").raw="";
  await assert.rejects(()=>lib.repository(fs).read(),/保护/);
});

test("matching ranks personal favorites, filters modes, and retains untouched text at the caret",()=>{
 const state=lib.save(lib.empty(),{name:"车漆特调",text:"自定义蓝漆",mode:"edit",append:false});
 const match=lib.suggest(state,"edit","清洁，车漆。保留轮毂",5);
 assert.equal(match.rows[0].name,"车漆特调");
 assert.equal(lib.complete(match,match.rows[0]),"清洁，自定义蓝漆。保留轮毂");
 assert.ok(match.rows.length<=4);
 assert.ok(!lib.suggest(state,"inpaint","车漆").rows.some(p=>p.mode==="edit"));
 assert.equal(lib.suggest(state,"edit","车"),null);
 assert.equal(lib.suggest(state,"edit","车漆，"),null);
 assert.equal(lib.suggest(state,"edit","AI感").rows[0].name,"去除 AI 感");
 assert.ok(lib.suggest(state,"edit","胎肩花纹").rows.some(p=>p.name==="轮胎精修"));
});
