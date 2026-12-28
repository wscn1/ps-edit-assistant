"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require.resolve("../plugin/panel-ui.js"),"utf8");

function fixture({reduce=false,noTimer=false}={}){
  const timers=new Map(),module={exports:{}};
  let scheduled=0,writes=0;
  const document={
    createElement(){
      return {
        children:[],style:{},attributes:{},
        get firstChild(){return this.children[0];},
        appendChild(c){this.children.push(c);},
        removeChild(c){this.children.splice(this.children.indexOf(c),1);},
        setAttribute(k,v){this.attributes[k]=v;writes++;},
        getAttribute(k){return this.attributes[k];},
        get textContent(){return this.text;},
        set textContent(value){this.text=value;writes++;}
      };
    }
  };
  vm.runInNewContext(source,{
    module,window:{matchMedia:()=>({matches:reduce})},
    setInterval(fn,delay){
      if(noTimer)throw Error("timers unavailable");
      timers.set(scheduled,{fn,delay});
      return scheduled++;
    },
    clearInterval(id){timers.delete(id);}
  });
  const ui=module.exports.create(document);
  return {ui,document,timers,writes:()=>writes,button:ui.element("div","runControl")};
}
const opacity=ring=>ring.children.map(dot=>dot.style.opacity);

test("progress updates only the changed label or elapsed time and reuses the ring",()=>{
  const {ui,button,timers,writes}=fixture();
  ui.progress(button,"提交中",0);
  const [ring,phase,divider,clock]=button.children;
  assert.equal(ring.className,"runSpinner");
  assert.equal(ring.children.length,8);
  assert.equal(ring.attributes["aria-hidden"],"true");
  assert.equal(phase.textContent,"提交中");
  assert.equal(divider.className,"runSeparator");
  assert.equal(clock.textContent,"00:00");
  assert.equal(button.attributes["aria-busy"],"true");
  const start=writes();
  ui.progress(button,"提交中",0.9);
  assert.equal(writes(),start);
  ui.progress(button,"生成中",0.9);
  assert.equal(writes(),start+2);
  ui.progress(button,"生成中",65.7);
  assert.equal(writes(),start+4);
  assert.equal(clock.textContent,"01:05");
  ui.progress(button,"下载原图 2/4",65);
  assert.equal(button.attributes["aria-label"],"下载原图 2/4，已用时 01:05");
  assert.equal(phase.textContent,"下载原图 2/4");
  assert.equal(button.firstChild,ring);
  assert.equal(timers.size,1);
  ui.clearProgress(button);
  assert.equal(timers.size,0);
  assert.equal(button.children.length,0);
});

test("ring cycles without layout changes, suspends for hidden panels and ignores stale callbacks",()=>{
  const {ui,button,timers,document,writes}=fixture();
  ui.progress(button,"处理中",0);
  const ring=button.firstChild,frame=opacity(ring),before=writes();
  const {fn,delay}=timers.get(0);
  assert.ok(delay>=100);
  fn();
  assert.equal(opacity(ring).filter((v,i)=>v!==frame[i]).length,2);
  for(let i=1;i<8;i++)fn();
  assert.deepEqual(opacity(ring),frame);
  assert.equal(writes(),before);
  document.hidden=true;fn();document.hidden=false;
  button.isConnected=false;fn();button.isConnected=true;
  assert.deepEqual(opacity(ring),frame);
  ui.clearProgress(button);
  ui.clearProgress(button);
  assert.equal(button.attributes["aria-busy"],"false");
  assert.equal(timers.size,0);
  ui.progress(button,"等待处理",0);
  fn();
  assert.deepEqual(opacity(ring),frame);
  assert.deepEqual(opacity(button.firstChild),frame);
  ui.clearProgress(button);
});

test("ending progress restores the original control or its updated label without enabling it",()=>{
  const {ui,button,timers}=fixture();
  button.panelControl=true;
  ui.disable(button,true);
  ui.label(button,"开始图像编辑");
  const original=button.firstChild;
  ui.progress(button,"生成中",11);
  ui.clearProgress(button);
  assert.equal(button.firstChild,original);
  assert.equal(button.attributes["aria-label"],"开始图像编辑");
  ui.progress(button,"下载原图",22);
  ui.label(button,"开始图像编辑");
  assert.equal(button.firstChild,original);
  assert.equal(timers.size,0);
  ui.progress(button,"贴回选区",23);
  ui.label(button,"生成图片");
  assert.equal(button.firstChild.textContent,"生成图片");
  assert.equal(button.attributes["aria-disabled"],"true");
  assert.equal(button.attributes["aria-busy"],"false");
  assert.equal(timers.size,0);
});

test("reduced motion and unavailable timers still display phase and time",()=>{
  for(const opts of [{reduce:true},{noTimer:true}]){
    const {ui,button,timers}=fixture(opts);
    for(const value of [NaN,undefined,-1,Infinity]){
      ui.progress(button,"等待处理",value);
      assert.equal(button.children[3].textContent,"00:00");
    }
    ui.progress(button,"继续查询",3602);
    assert.equal(button.children[3].textContent,"60:02");
    assert.equal(timers.size,0);
    ui.clearProgress(button);
  }
});
