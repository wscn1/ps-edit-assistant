"use strict";
const {test} = require("node:test");
const assert = require("node:assert/strict");
const html = require("node:fs").readFileSync(require.resolve("../plugin/index.html"),"utf8");
const {APPS} = require("../plugin/runninghub.js");
const lora = require("../plugin/lora.js");
const {mount} = require("../plugin/lora-picker.js");
const panelUi = require("../plugin/panel-ui.js");

function fixture(store = new Map()) {
  function node() {
    return {
      style:{}, children:[], events:{},
      appendChild(n) { this.children.push(n); },
      removeChild(n) { this.children.splice(this.children.indexOf(n),1); },
      setAttribute(k,v) { this[k]=v; },
      addEventListener(k,v) { this.events[k]=v; },
      click() { this.events.click(); }
    };
  }
  const n = Object.fromEntries([...html.matchAll(/ id="([^"]+)"/g)].map(([,id]) => [id,node()]));
  n.inpaintUseLora.checked = true;
  const document = {createElement:node,getElementById:id=>n[id]};
  const prefs = {getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
  const picker = mount({document,prefs,apps:APPS,ui:panelUi.create(document),status:t=>n.status.textContent=t});
  const rows = n.inpaintLoraList.children;
  const pick = i => rows[i].children[0].children[0];
  const trash = i => rows[i].children[0].children[1];
  function add(name) {
    n.loraHead.children[0].click();
    n.inpaintLoraName.value = name;
    n.inpaintSaveLora.click();
  }
  return {picker,n,store,rows,pick,trash,add};
}

test("LoRA list accepts the first click, keeps stable rows and restores selections per workflow",() => {
  const {picker,n,rows,pick,store} = fixture();
  assert.doesNotMatch(html,/<sp-dropdown id="loraSelect"/);
  picker.workflow(APPS.inpaint);
  assert.equal(picker.selected,lora.DEFAULT);
  const target = pick(1);
  n.loraSelect.click();
  assert.equal(n.inpaintLoraList.style.display,"block");
  target.click();
  assert.equal(n.inpaintLoraList.style.display,"none");
  assert.equal(picker.selected,APPS.img2img.defaultLora);
  assert.equal(target["aria-pressed"],"true");
  assert.equal(pick(0)["aria-pressed"],"false");
  assert.equal(n.loraSelect.title,APPS.img2img.defaultLora);
  assert.equal(pick(1),target);
  assert.equal(rows.length,2);
  picker.workflow(APPS.flux);
  assert.equal(picker.selected,lora.DEFAULT);
  picker.workflow(APPS.inpaint);
  assert.equal(picker.selected,APPS.img2img.defaultLora);
  const reopened = fixture(store);
  reopened.picker.workflow(APPS.inpaint);
  assert.equal(reopened.picker.selected,APPS.img2img.defaultLora);
});

test("LoRA opt-out affects only inpaint and busy state blocks clicks, keyboard and add",() => {
  const {picker,n,pick} = fixture();
  picker.workflow(APPS.inpaint);
  n.loraSelect.click();
  n.loraToggleLabel.click();
  assert.equal(n.inpaintUseLora.checked,false);
  assert.equal(n.loraSelect["aria-disabled"],"true");
  assert.equal(n.inpaintLoraList.style.display,"none");
  picker.workflow(APPS.img2img);
  assert.equal(n.loraToggle.style.display,"none");
  assert.equal(n.loraSelect.disabled,false);
  n.loraSelect.click();
  picker.setBusy(true);
  pick(0).click();
  n.loraHead.children[0].click();
  n.loraSelect.events.keydown({key:"Enter",preventDefault(){}});
  assert.equal(n.loraAdd.style.display,"none");
  assert.equal(n.loraSelect["aria-expanded"],"false");
  assert.equal(picker.selected,APPS.img2img.defaultLora);
  picker.setBusy(false);
  n.loraSelect.events.keydown({key:"Enter",preventDefault(){}});
  pick(0).events.keydown({key:" ",preventDefault(){}});
  assert.equal(picker.selected,lora.DEFAULT);
  picker.workflow(APPS.kandinsky);
  assert.equal(n.loraOptions.style.display,"none");
});

test("opening at the bottom of the dock reveals the options without moving hidden rows",async() => {
  const {picker,n,rows} = fixture();
  picker.workflow(APPS.flux);
  n.scrollArea.scrollTop=60;
  n.scrollArea.getBoundingClientRect=()=>({top:0,bottom:400,height:400});
  n.loraSelect.getBoundingClientRect=()=>({top:340,bottom:371});
  n.inpaintLoraList.getBoundingClientRect=()=>({top:371,bottom:450});
  rows[0].getBoundingClientRect=()=>({top:374,bottom:407});
  n.loraSelect.click();
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(n.scrollArea.scrollTop,114);
  n.loraSelect.click();
  n.loraSelect.click();
  n.loraSelect.click();
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(n.scrollArea.scrollTop,114);
});

test("custom LoRA names require confirmation to remove and defaults are protected",() => {
  const {picker,n,rows,pick,trash,store,add} = fixture();
  picker.workflow(APPS.flux);
  assert.ok(!trash(0) && !trash(1));
  add("folder/model.safetensors");
  assert.equal(n.loraAdd.style.display,"block");
  assert.equal(rows.length,2);
  n.loraCancel.click();
  const paint = "Car paint 2026.safetensors";
  add(paint);
  assert.equal(n.loraCaption.textContent,"Car paint 2026");
  assert.equal(pick(2).children[1].textContent,paint);
  picker.workflow(APPS.inpaint);
  add(paint);
  assert.equal(rows.length,3);
  n.loraSelect.click();
  trash(2).click();
  assert.equal(rows.length,3);
  rows[2].children[1].children[1].click();
  assert.equal(picker.selected,paint);
  trash(2).click();
  rows[2].children[1].children[0].click();
  assert.equal(rows.length,2);
  assert.equal(picker.selected,lora.DEFAULT);
  assert.equal(store.has("lora-selected-inpaint"),false);
  assert.equal(store.has("lora-selected-flux"),false);
  assert.deepEqual(JSON.parse(store.get(lora.STORAGE_KEY)),[]);
});

test("legacy stored default does not consume a custom slot and long file names remain intact",() => {
  const legacy = [APPS.img2img.defaultLora, ...Array.from({length:29},(_,i)=>i+".safetensors")];
  const {picker,n,add,store,rows,pick} = fixture(new Map([[lora.STORAGE_KEY, JSON.stringify(legacy)]]));
  picker.workflow(APPS.flux);
  const long = "a".repeat(168)+".safetensors";
  add(long);
  assert.equal(pick(31).children[1].textContent,long);
  assert.equal(JSON.parse(store.get(lora.STORAGE_KEY)).length,30);
  add("over-limit.safetensors");
  assert.match(n.status.textContent,/最多保存 30/);
  assert.equal(rows.length,32);
  assert.equal(picker.selected,long);
});
