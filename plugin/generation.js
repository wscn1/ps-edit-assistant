"use strict";

// Only preset dimensions can override the default Seedream 2K size.
const SIZES=Object.freeze({
  "1:1":"2048x2048","16:9":"2816x1584","9:16":"1584x2816",
  "4:3":"2368x1776","3:2":"2496x1664","5:4":"2320x1856",
  "3:4":"1776x2368","2:3":"1664x2496","4:5":"1856x2320",
  "21:9":"3136x1344","4:1":"3840x960","1:4":"960x3840"
});
function ratio(value){
  if(value===undefined||value==="auto")return "auto";
  if(typeof value!=="string"||!Object.prototype.hasOwnProperty.call(SIZES,value))throw Error("请选择有效的生成比例。");
  return value;
}

function mount({get,ui,select}){
  const line=get("ratioBar"),menu=get("ratioMenu");
  const choices=["auto",...Object.keys(SIZES)],buttons=[];
  const label=value=>value==="auto"?"自动":value;
  const more=ui.element("div","ratioMore"),current=ui.element("span","ratioValue");
  more.setAttribute("aria-controls","ratioMenu");
  more.appendChild(current);
  more.appendChild(ui.icon("chevron-down",12));
  function expand(open){
    menu.style.display=open?"flex":"none";
    more.setAttribute("aria-expanded",String(open));
  }
  function escape(event){
    if(event.key==="Escape" && menu.style.display==="flex"){
      event.preventDefault();
      expand(false);
      more.focus?.();
    }
  }
  line.addEventListener("keydown",escape);
  menu.addEventListener("keydown",escape);
  function render(value){
    const custom=choices.indexOf(value)>=4;
    current.textContent=custom?value:"更多";
    more.className="ratioMore"+(custom?" chosen":"");
    ui.describe(more,custom?"当前画幅 "+value+"，切换其他比例":"更多画幅比例");
    buttons.forEach((button,i)=>{
      button.setAttribute("aria-pressed",String(choices[i]===value));
      button.className="ratioPick"+(choices[i]===value?" chosen":"");
    });
    expand(false);
  }
  choices.forEach((value,i)=>{
    const button=ui.element("div","ratioPick");
    ui.describe(button,value==="auto"?"自动选择画幅":"画幅 "+value);
    if(i>=4){
      const [x,y]=value.split(":").map(Number);
      const sample=ui.element("span","ratioSample");
      sample.style.width=Math.round(16*x/Math.max(x,y))+"px";
      sample.style.height=Math.round(16*y/Math.max(x,y))+"px";
      sample.setAttribute("aria-hidden","true");
      button.appendChild(sample);
    }
    button.appendChild(ui.element("span","ratioValue",label(value)));
    ui.activate(button,()=>{select(value);if(i>=4)more.focus?.();});
    buttons.push(button);
    (i<4?line:menu).appendChild(button);
  });
  ui.activate(more,()=>expand(menu.style.display!=="flex"));
  line.appendChild(more);
  return {render,close:()=>expand(false),disable(value){
    if(value)expand(false);
    for(const button of [...buttons,more])ui.disable(button,value);
  }};
}
module.exports={SIZES,ratio,mount};
