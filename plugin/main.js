"use strict";
const { storage, entrypoints, shell } = require("uxp");
const ps = require("photoshop");
const core = require("./core.js");
const { fixedInput } = require("./config.js");
const editLogic = require("./edit-core.js");
const selectionEdit = require("./selection-edit.js");
const fs = storage.localFileSystem;
const upscale = require("./upscale.js");
const imageFiles = require("./image-files.js");
const clipboard = require("./clipboard.js");
const runninghub = require("./runninghub.js");
const lora = require("./lora.js");
const maskEditor = require("./mask-editor.js");
const polling = require("./polling.js");
const updates = require("./updates.js");
const pluginVersion = require("./manifest.json").version;
const promptPanel = require("./prompt-panel.js");
const maskDialog = require("./mask-dialog.js");
const generation = require("./generation.js");
const panelUi = require("./panel-ui.js").create(document);
let library, ratioPicker, loraPicker;
let generateRatio = "auto";
let activeRun = null, panelVisible = true, openTools = null;
const history = [];
let upscaleReference = null;
let referenceButtons = [];
const historyButtons = [];
let serial = 0;
let resolution = "4k";
let upscaleTask = null;
const CVKEY = "cv-upscale-api-key";
const RHKEY = "runninghub-api-key";
const KEY = "ark-api-key";
const $ = id => document.getElementById(id);
let references = [];
let busy = false;
let initialization;
let mode = "edit";
let accountOpen = false;
let advancedOpen = false;
let advancedApp = null;
let advancedSource = null;
let runninghubTask = null;
let pollControl = null;
let cleanup;
function mountResults(){
  return require("./session-results.js").mount({
    document,ui:panelUi,history,isBusy:()=>busy,
    isProtected:entry=>!!runninghubTask && runninghubTask.entries.includes(entry),
    guarded,remove:deleteResult,closeTools:closeResultTools,status
  });
}
const advancedButtons = [];
let imagePasteEventAt = 0;
let availableRelease = null;
let updateChecking = false;
let versionClicks = 0;
let firstVersionClick = 0;
function versionActivated() {
  if (busy || updateChecking) return;
  const now = Date.now();
  if (now - firstVersionClick > 3000) { versionClicks = 0; firstVersionClick = now; }
  versionClicks++;
  if (versionClicks < 5) return;
  versionClicks = 0;
  checkUpdate();
}
async function checkUpdate() {
  if (busy || updateChecking) return;
  updateChecking = true;
  availableRelease = null;
  $("updatePanel").style.display = "none";
  status("正在检查更新…");
  try {
    const release = await updates.checkLatest(pluginVersion);
    availableRelease = release.available ? release : null;
    $("updatePanel").style.display = release.available ? "flex" : "none";
    if (release.available) { $("updateMessage").textContent = "发现新版 " + release.version; status("准备就绪"); }
    else status("当前版本不低于最新公开版（" + release.version + "）。");
  } catch (error) {
    status(error && error.message ? error.message : "检查更新失败，请稍后重试。", true);
  } finally {
    updateChecking = false;
  }
}
async function openRelease() {
  if (!availableRelease) return;
  try {
    const result = await shell.openExternal(availableRelease.url, "在浏览器中打开 PS编辑助手的 GitHub 发布页，以下载并安装新版插件。");
    if (result) throw new Error(result);
  } catch (error) { status(error && error.message ? error.message : "无法打开发布页。", true); }
}
function drawAdvancedCrown() {
  const canvas = $("advancedCrown");
  try {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("2D canvas unavailable");
    context.scale(2, 2);
    context.fillStyle = "#e3ad49";
    context.beginPath();
    context.moveTo(2, 7); context.lineTo(7, 10); context.lineTo(12, 3);
    context.lineTo(17, 10); context.lineTo(22, 7); context.lineTo(20, 18);
    context.lineTo(4, 18); context.closePath(); context.fill();
    context.fillRect(4, 20, 16, 2);
  } catch (_) { $("crownFallback").style.display = "block"; canvas.style.display = "none"; }
}
function status(text,error=false){
  const line=$("status");
  line.textContent=text;
  line.className=error?"error":"";
  line.style.display=text?"block":"none";
}
// Animate only the action that the user invoked. The active control still
// shows the phase while a task ID and pause button are available underneath.
function drawRun(){
  const run=activeRun;
  if(!run || !panelVisible)return;
  panelUi.progress(run.node,run.phase,(Date.now()-run.start)/1000);
  if(run.timer==null && typeof setInterval==="function")run.timer=setInterval(drawRun,1000);
}
function stopRunDisplay(){
  if(!activeRun)return;
  if(activeRun.timer!=null)clearInterval(activeRun.timer);
  activeRun.timer=null;
  panelUi.clearProgress(activeRun.node);
}
function phase(text){
  if(!activeRun)return;
  activeRun.phase=text;
  drawRun();
}
function runControls(){
  const standard=$("run"),advanced=$("advancedRun");
  const active=activeRun?.node;
  const selection=references.some(r=>r.snapshot);
  const label=mode==="upscale"?"开始智能超清":mode==="generate"?"生成图片":selection?"编辑并贴回选区":"开始图像编辑";
  if(active!==standard)panelUi.label(standard,label);
  if(active!==advanced)panelUi.label(advanced,"开始"+(advancedApp?advancedApp.action:"处理"));
  standard.style.display=upscaleTask && mode==="upscale" && active!==standard?"none":"flex";
  advanced.style.display=runninghubTask && active!==advanced?"none":"flex";
  panelUi.disable(standard,busy||!!(upscaleTask&&mode==="upscale"));
  panelUi.disable(advanced,busy||!!runninghubTask);
}
function protectDocument(snapshot){
  if(activeRun)status(snapshot?"将自动贴回，请勿修改原文档。":"");
}
function toggleAccount(open) {
  cleanup.reset();
  library?.dismiss();
  accountOpen = open;
  $("accountPanel").style.display = open ? "block" : "none";
  $("toggleAccount").textContent = open ? "收起账号" : "账号设置";
}
function toggleAdvanced(open) {
  if (busy) return;
  if (library) library.dismiss();
  cleanup.reset();
  ratioPicker?.close();
  closeResultTools();
  advancedOpen = open;
  $("standardPanel").style.display = open ? "none" : "block";
  $("advancedPanel").style.display = open ? "block" : "none";
  $("advancedToggle").setAttribute("aria-pressed", open ? "true" : "false");
}
function selectAdvancedApp(id) {
  if (busy) return;
  if (library) library.dismiss();
  cleanup.reset();
  closeResultTools();
  advancedApp = runninghub.app(id);
  $("recoverBox").style.display = "none";
  $("recoverToggle").textContent = "按任务 ID 取回结果";
  $("recoverId").value = "";
  $("advancedTitle").textContent = advancedApp.name;
  $("advancedWork").style.display = "block";
  runControls();
  $("inpaintOptions").style.display = id === "inpaint" ? "block" : "none";
  $("advancedBlendGroup").style.display = id === "inpaint" ? "none" : "block";
  loraPicker.workflow(advancedApp);
  $("batchOptions").style.display = id === "img2img" ? "block" : "none";
  $("img2imgOptions").style.display = id === "img2img" ? "block" : "none";
  advancedButtons.forEach(button => { button.className = button.appId === id ? "active" : ""; });
  if (id === "inpaint" && !advancedSource && ps.app.documents.length && ps.app.activeDocument.selection.bounds)
    return guarded(advancedSelection);
}
function renderAdvancedApps() {
  const host = $("advancedList");
  for (const app of Object.values(runninghub.APPS)) {
    const item = document.createElement("button");
    item.textContent = app.name;
    item.appId = app.id;
    item.addEventListener("click", () => selectAdvancedApp(app.id));
    host.appendChild(item);
    advancedButtons.push(item);
  }
}
function setMode(next, force = false) {
  if (busy && !force) return;
  cleanup.reset();
  closeResultTools();
  mode = next;
  $("referenceTitle").textContent=mode==="generate"?"参考图（可选）":"参考图";
  $("ratioOptions").style.display=mode==="generate"?"block":"none";
  ratioPicker?.render(generateRatio);
  for (const [id, value] of [["modeEdit","edit"],["modeGenerate","generate"],["modeUpscale","upscale"]]) {
    $(id).className = mode === value ? "mode active" : "mode";
    $(id).setAttribute("aria-pressed", mode === value ? "true" : "false");
  }
  $("backgroundOptions").style.display = mode === "upscale" ? "none" : "flex";
  $("upscaleOptions").style.display = mode === "upscale" ? "block" : "none";
  $("promptArea").style.display = mode === "upscale" ? "none" : "block";
  $("prompt").setAttribute("placeholder", mode === "edit" ? "例如：保持图1背景不变，参考图2的车辆细节修复图1车身。" : "描述画面，可用图1、图2指定参考内容…");
  referenceState();
  setBusy(false);
}
let discardPrompt=null;
function taskReceipt(id,task){
  const receipt=$(id);
  receipt.style.display=task?"block":"none";
  receipt.textContent=task?task.label+" · 任务 "+(task.taskId||task.id)+
    (task.total?"\n已取回 "+task.completed.size+" / "+task.total+" 张":""):"";
}
function setBusy(value) {
  busy = value;
  discardPrompt=null;
  taskReceipt("advancedReceipt",runninghubTask);
  taskReceipt("upscaleReceipt",upscaleTask);
  if(value)cleanup.reset();
  library?.dismiss();
  runControls();
  ratioPicker?.disable(value);
  loraPicker?.setBusy(value);
  ["batchAmount","img2imgDenoise","modeUpscale","cvKey","rhKey","detail","res4k","res8k","modeEdit",
    "modeGenerate","blendPercent","advancedBlendPercent","saveKey","forgetKey","addReference","useSelection",
    "pasteReference","clearReference","prompt","apiKey","transparent","advancedToggle","advancedBack","advancedSelection",
    "advancedUpload","advancedPaste","inpaintPrompt","inpaintDenoise","inpaintEdit","inpaintBlendPercent"
  ].forEach(id=>{$(id).disabled=value;});
  referenceButtons.forEach(button => { button.disabled = value; });
  advancedButtons.forEach(button => { button.disabled = value; });
  historyButtons.forEach(button=>panelUi.disable(button,value));
  cleanup.refresh();
  $("discardUpscale").style.display = upscaleTask ? "block" : "none";
  $("discardUpscale").disabled = !upscaleTask || (value && (!pollControl || pollControl.kind !== "upscale"));
  $("discardUpscale").textContent = value && pollControl && pollControl.kind === "upscale" ? "暂停查询（保留任务）" : "放弃任务记录";
  $("resumeUpscale").disabled = value || !upscaleTask;
  $("resumeUpscale").style.display = upscaleTask && !value ? "block" : "none";
  $("recoverToggle").style.display = runninghubTask ? "none" : "block";
  if (runninghubTask) {
    $("recoverBox").style.display = "none";
    $("recoverToggle").textContent = "按任务 ID 取回结果";
  }
  $("recoverToggle").disabled = $("recoverId").disabled = $("recoverRun").disabled = !!value || !!runninghubTask;
  $("advancedResume").style.display = runninghubTask && !value ? "block" : "none";
  $("advancedDiscard").style.display = runninghubTask ? "block" : "none";
  $("advancedResume").disabled = value || !runninghubTask;
  $("advancedDiscard").disabled = !runninghubTask || (value && (!pollControl || pollControl.kind !== "runninghub"));
  $("advancedDiscard").textContent = value && pollControl && pollControl.kind === "runninghub" ? "暂停查询（保留任务）" : "放弃任务记录";
}
function pausePoll(kind) {
  if (!polling.pause(pollControl,kind)) return false;
  status("已暂停查询，任务 ID 已保留，可稍后继续查询。服务端可能仍在处理。");
  return true;
}
function discardQuery(kind) {
  if(pausePoll(kind)||busy)return;
  const rh=kind==="runninghub",task=rh?runninghubTask:upscaleTask;
  if(!task)return;
  if(!discardPrompt||discardPrompt.task!==task||Date.now()>discardPrompt.until){
    discardPrompt={task,until:Date.now()+8000};
    status("仅清除本机记录，服务端仍可能执行并计费。确定放弃请在 8 秒内再次点击。",true);
    return;
  }
  if(rh)runninghubTask=null;else upscaleTask=null;
  setBusy(false);
  status("已放弃本机记录，服务端任务不会取消。");
}
function queryFailure(error){
  if(error.terminal)return error;
  const reason=error.message||"连接中断";
  return new Error(reason+"\n任务已保留，继续查询无需重新提交。");
}
async function guarded(action,runNode=null) {
  if (busy) return;
  try {
    if(runNode){
      activeRun={node:runNode,phase:"准备中",start:Date.now()};
      status("");
    }
    setBusy(true);
    drawRun();
    await action();
  } catch (err) { status(err.message || "操作失败，请重试。", true); }
  finally {
    stopRunDisplay();
    activeRun=null;
    setBusy(false);
  }
}
function referenceState() {
  const host = $("references");
  while (host.firstChild) host.removeChild(host.firstChild);
  referenceButtons = [];
  if (!references.includes(upscaleReference)) upscaleReference = references[0] || null;
  references.forEach((ref,index) => {
    const row = document.createElement("div"); row.className = "referenceCard";
    const handle = document.createElement("button"); handle.className = "dragHandle small"; handle.textContent = "⋮⋮"; handle.setAttribute("aria-label", "长按拖动排序；方向键调整顺序");
    handle.addEventListener("keydown", event => { if (busy || !["ArrowUp","ArrowDown"].includes(event.key)) return; event.preventDefault(); moveReference(ref, event.key === "ArrowUp" ? index - 1 : index + 1); });
    let timer, armed = false;
    handle.addEventListener("pointerdown", event => { if (busy) return; timer = setTimeout(() => { armed = true; row.classList.add("dragging"); }, 220); if (handle.setPointerCapture) handle.setPointerCapture(event.pointerId); });
    handle.addEventListener("pointermove", event => { if (!armed) return; const target = Array.from(host.children).find(child => { const b=child.getBoundingClientRect(); return event.clientY >= b.top && event.clientY < b.bottom; }); if (target && target !== row) target.classList.add("dropTarget"); Array.from(host.children).filter(child => child !== target).forEach(child => child.classList.remove("dropTarget")); });
    const release = event => { clearTimeout(timer); if (armed) { const target = Array.from(host.children).find(child => { const b=child.getBoundingClientRect(); return event.clientY >= b.top && event.clientY < b.bottom; }); const at = target ? Array.from(host.children).indexOf(target) : index; armed = false; row.classList.remove("dragging"); if (at !== index) moveReference(ref, at); else referenceState(); } };
    handle.addEventListener("pointerup", release); handle.addEventListener("pointercancel", release);
    row.appendChild(handle); referenceButtons.push(handle);
    if (mode === "upscale") {
      if (ref === upscaleReference) row.classList.add("upscaleSelected");
      const choose=document.createElement("div");choose.className="referencePick";
      choose.setAttribute("role", "button");choose.setAttribute("tabindex", "0");
      choose.setAttribute("aria-label", "将图"+(index+1)+"设为超清对象："+ref.name);
      choose.setAttribute("aria-pressed", ref===upscaleReference?"true":"false");
      choose.title=ref===upscaleReference?"当前超清对象":"点击设为超清对象";
      const thumb=document.createElement("span");thumb.className="referencePickThumb";
      const img=document.createElement("img");img.src=ref.thumb || ref.data;img.className="referenceThumb";thumb.appendChild(img);
      if (ref === upscaleReference) { const badge=document.createElement("span");badge.className="referencePickBadge";badge.textContent="✓";thumb.appendChild(badge); }
      choose.appendChild(thumb);
      const label=document.createElement("span");label.className="referencePickName";label.textContent="图"+(index+1)+" · "+ref.name;choose.appendChild(label);
      choose.addEventListener("click",()=>{if(!busy){upscaleReference=ref;referenceState();}});row.appendChild(choose);referenceButtons.push(choose);
      choose.addEventListener("keydown",event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();if(!busy){upscaleReference=ref;referenceState();}}});
    } else {
      const img = document.createElement("img");img.src=ref.thumb || ref.data;img.className="referenceThumb";row.appendChild(img);
      const info=document.createElement("div");info.className="referenceInfo";row.appendChild(info);
      const label=document.createElement("p");label.textContent="图"+(index+1)+" · "+ref.name;info.appendChild(label);
    }
    const remove=document.createElement("button");remove.className="small";remove.textContent="移除";
    remove.addEventListener("click",()=>{if(!busy){references=references.filter(r=>r!==ref);ref.file.delete().catch(()=>{});referenceState();setBusy(false);}});
    row.appendChild(remove);referenceButtons.push(remove);host.appendChild(row);
  });
  referenceButtons.forEach(b=>{b.disabled=busy;});
  $("referenceState").textContent = references.length ? references.length + " / 10 张" : "";
  $("editOptions").style.display = (mode !== "generate") ? "block" : "none";
}
function moveReference(ref, target) {
  const from = references.indexOf(ref);
  if (from < 0 || target < 0 || target >= references.length || from === target) return;
  references.splice(from, 1); references.splice(target, 0, ref);
  referenceState();
}
function checkReference(bytes, replacingSelection=false) {
  const existing = replacingSelection ? references.filter(r=>!r.snapshot) : references;
  if (existing.length >= 10) throw new Error("最多 10 张参考图（含选区），请先移除一张。");
  if (bytes.length > 30*1024*1024 || existing.reduce((n,r)=>n+r.length,0)+bytes.length>60*1024*1024) throw new Error("参考图单张不超过 30MB，总计不超过 60MB。");
}
async function addReferenceBytes(bytes,name,snapshot) {
  const type=core.imageType(bytes);checkReference(bytes,!!snapshot);
  const file=await writeTemp(bytes,type);
  const ref={name,file,length:bytes.length,data:"data:image/"+type+";base64,"+core.encode(bytes),snapshot};
  // The selection snapshot is already an encoded JPEG. Reopening it in
  // Photoshop just to make a thumbnail flashes the workspace unnecessarily.
  if (snapshot) ref.thumb=ref.data;
  else try { ref.thumb="data:image/jpeg;base64,"+await imageFiles.jpeg(file,96,100000,false); } catch (_) {}
  if(snapshot) { const old=references.findIndex(r=>r.snapshot); if(old<0) references.unshift(ref); else { const previous=references[old]; references.splice(old,1,ref); if(upscaleReference===previous)upscaleReference=ref; previous.file.delete().catch(()=>{}); } }
  else references.push(ref);
  referenceState();
}
async function useSelection() {
  const snapshot=await selectionEdit.capture(Number($("blendPercent").value),mode==="edit" && !$("transparent").checked);
  const compatibility=snapshot.captureMode==="compatibility";
  const bytes=core.decode(snapshot.image.split(",")[1]);delete snapshot.image;
  await addReferenceBytes(bytes,"选区快照",snapshot);
  status(compatibility ? "已添加选区参考（兼容快照模式）。" : "已添加选区参考。");
}
function selectionIsNewer(snapshot) {
  const doc=ps.app.activeDocument;
  if(!snapshot || !doc || doc.id!==snapshot.documentID || !doc.selection || !doc.selection.bounds)return false;
  if(!doc.activeHistoryState || doc.activeHistoryState.id!==snapshot.historyID)return true;
  if(snapshot.anchorLayerID && doc.activeLayers && doc.activeLayers[0] && doc.activeLayers[0].id!==snapshot.anchorLayerID)return true;
  const bounds=doc.selection.bounds,old=snapshot.bounds;
  if(!old)return false;
  return Math.floor(bounds.left)!==old.left || Math.floor(bounds.top)!==old.top ||
    Math.ceil(bounds.right)!==old.right || Math.ceil(bounds.bottom)!==old.bottom;
}
async function refreshSelectionReference() {
  const ref=references.find(item=>item.snapshot);
  if(ref && selectionIsNewer(ref.snapshot))await useSelection();
}
function pickImageFiles(allowMultiple) {
  const extensions = imageFiles.INPUT_EXTENSIONS;
  // Windows UXP prepends "*." to each filter. Group the supported images first.
  const types = require("os").platform() === "win32"
    ? [extensions.join(";*."), ...extensions]
    : [...extensions];
  return fs.getFileForOpening({types, allowMultiple});
}
async function pickReferences() {
  const selected=await pickImageFiles(true);
  if(!selected || (Array.isArray(selected) && !selected.length))return;
  const files=Array.isArray(selected)?selected:[selected];
  if(files.length+references.length>10)throw new Error("最多 10 张参考图（含选区）。");
  const prepared=[];
  let total=references.reduce((sum,ref)=>sum+ref.length,0);
  for(const file of files) {
    const bytes=await imageFiles.readInput(file);
    total+=bytes.length;
    if(total>60*1024*1024)throw new Error("参考图总计不能超过 60MB。");
    prepared.push({name:file.name,bytes});
  }
  const original=references.slice();
  try { for(const item of prepared)await addReferenceBytes(item.bytes,item.name); }
  catch(error) {
    for(const ref of references)if(!original.includes(ref))try{await ref.file.delete();}catch(_){}
    references=original;referenceState();throw error;
  }
}
async function pasteReference(quiet=false, eventData=null) {
  const bytes = await clipboardBytes(eventData, quiet);
  if (!bytes) return;
  await addReferenceBytes(bytes,"粘贴图片");status("已将剪贴板图片添加到参考图。");
}
async function clipboardBytes(eventData=null, quiet=false) {
  let content, bytes, readError;
  if (eventData) { try { bytes = await clipboard.extract(eventData); } catch (error) { readError = error; } }
  if (!bytes && typeof navigator !== "undefined" && navigator.clipboard) {
    for (const method of ["read", "getContent"]) {
      if (!navigator.clipboard[method]) continue;
      try { content = await navigator.clipboard[method](); bytes = await clipboard.extract(content); if (bytes) break; }
      catch (error) { readError = error; }
    }
  }
  if (bytes) return bytes;
  const formats = content && (Object.keys(content).concat(content.types ? Array.from(content.types) : []));
  const imageAdvertised = formats && formats.some(type => /^image\//i.test(type));
  if (quiet && clipboard.hasText(content || eventData) && !imageAdvertised) return null;
  let file;
  try { file=await imageFiles.pasteClipboard(); }
  catch (error) {
    if (quiet && !readError && !imageAdvertised) return null;
    const detail = error && error.message ? error.message : "Photoshop 未能读取图像";
    const apiDetail = readError && readError.message ? "；剪贴板接口：" + readError.message : "";
    throw new Error(detail + apiDetail);
  }
  try { return new Uint8Array(await file.read({format:storage.formats.binary})); }
  finally {try{await file.delete();}catch(_){}}
}
function validSnapshot(ref, percent=Number($("blendPercent").value)) {
  if(!ref || !ref.snapshot)return null;
  const snapshot={...ref.snapshot,percent};
  editLogic.verifyTarget(Array.from(ps.app.documents).find(doc=>doc.id===snapshot.documentID),snapshot);
  return snapshot;
}
async function generate() {
  await refreshSelectionReference();
  const apiKey = $("apiKey").value.trim();
  const userPrompt = $("prompt").value.trim();
  const body = core.buildRequest(fixedInput({prompt:userPrompt,aspectRatio:generateRatio,
    transparent:$("transparent").checked,watermark:false,images:references.map(r=>r.data)}));
  const started=Date.now();
  status("");
  phase("生成中");
  const next=await core.generate(apiKey,body);
  const elapsed=Date.now()-started;
  phase("保存结果");
  await showResult(next,"图像生成",null,elapsed,userPrompt,"generate");
}
async function writeTemp(bytes, type) {
  const folder = await fs.getTemporaryFolder();
  const file = await folder.createFile("ps-edit-" + Date.now() + "-" + (++serial) + "." + type, {overwrite:false});
  try { await file.write(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), {format:storage.formats.binary}); }
  catch (error) { try { await file.delete(); } catch (_) {} throw error; }
  return file;
}
async function cleanupStaleResults() {
  const folder = await fs.getTemporaryFolder();
  if (!folder.getEntries) return;
  for (const entry of await folder.getEntries()) {
    if (entry.isFile && /^ps-edit-\d+-\d+\.(png|jpeg)$/.test(entry.name)) {
      try { await entry.delete(); } catch (_) {}
    }
  }
}
function button(parent, text, action) {
  const node = document.createElement("button");
  node.textContent = text;
  node.setAttribute("variant", "secondary");
  node.disabled = busy;
  node.addEventListener("click", () => guarded(action));
  parent.appendChild(node); historyButtons.push(node);
  return node;
}
function closeResultTools(){
  if(!openTools || activeRun?.node===openTools.progress)return;
  openTools.panel.style.display="none";
  openTools.trigger.setAttribute("aria-expanded","false");
  openTools=null;
}
function toggleTools(panel,trigger,progress=null){
  if(busy)return;
  const close=openTools?.panel===panel;
  closeResultTools();
  if(close)return;
  panel.style.display="block";
  trigger.setAttribute("aria-expanded","true");
  openTools={panel,trigger,progress};
}
function durationText(ms){
  if(!Number.isFinite(ms)||ms<0)return "";
  if(ms<1000)return "<1 秒";
  const seconds=Math.round(ms/1000);
  if(seconds<60)return seconds+" 秒";
  return Math.floor(seconds/60)+" 分"+(seconds%60?" "+seconds%60+" 秒":"");
}
function resultIcon(row,name,label,action){
  const control=panelUi.iconButton(name,label,action,name==="more"?18:20);
  panelUi.disable(control,busy);
  row.appendChild(control);
  historyButtons.push(control);
  return control;
}
function mountUpscaleShortcut(entry,row){
  const wrap=panelUi.element("div","resultTools");
  wrap.style.display="none";
  entry.card.appendChild(wrap);
  const line=panelUi.element("div","resultConfirmation");
  wrap.appendChild(line);
  const cancel=button(line,"取消",closeResultTools);
  const confirm=panelUi.element("div","runControl");
  const trigger=resultIcon(row,"hi","智能超清",()=>{
    if(upscaleTask){
      toggleAdvanced(false);
      setMode("upscale");
      status("已有超清任务，请继续查询原任务。");
      $("resumeUpscale").scrollIntoView?.({block:"nearest"});
      return;
    }
    panelUi.label(confirm,"开始 "+resolution.toUpperCase()+" 超清");
    toggleTools(wrap,trigger,confirm);
  });
  trigger.setAttribute("aria-expanded","false");
  panelUi.activate(confirm,()=>{
    if(openTools?.panel!==wrap||entry.removed||busy)return;
    cancel.style.display="none";
    return guarded(()=>startUpscale(entry),confirm).finally(()=>{
      cancel.style.display="block";
      closeResultTools();
    });
  });
  line.appendChild(confirm);
  historyButtons.push(confirm);
}
function reusePrompt(entry){
  if(busy||entry.removed)return;
  closeResultTools();
  const inpaint=entry.sourceMode==="inpaint";
  toggleAdvanced(inpaint);
  if(inpaint)selectAdvancedApp("inpaint");else setMode(entry.sourceMode);
  const field=$(inpaint?"inpaintPrompt":"prompt");
  field.value=entry.prompt;
  status("");
  field.focus?.();
  field.scrollIntoView?.({block:"nearest"});
}
async function showResult(next,label,snapshot,elapsedMs,prompt="",sourceMode="upscale",batchIndex=0){
  const file=await writeTemp(next.bytes,next.type);
  const entry={file,type:next.type,label,snapshot,elapsedMs,prompt,sourceMode};
  const duration=durationText(elapsedMs);
  const standard=sourceMode==="edit"||sourceMode==="generate";
  const aspect=sourceMode==="generate" ? (generateRatio==="auto"?"自动":generateRatio) : "";
  const captionText=standard?"Seedream 5.5":label;
  const summary=[standard?label+" · "+captionText:label,aspect&&"画幅 "+aspect,duration&&"耗时 "+duration].filter(Boolean).join(" · ");
  const card=panelUi.element("div","resultCard");
  const preview=panelUi.element("img","resultPreview");
  preview.alt=label;
  preview.setAttribute("title",summary);
  preview.addEventListener("load",schedulePreviews);
  card.appendChild(preview);
  const footer=panelUi.element("div","resultFooter");
  const caption=panelUi.element("span","hint resultCaption",captionText);
  caption.setAttribute("title",summary);
  footer.appendChild(caption);
  if(duration){
    const timing=panelUi.element("div","hint resultTime");
    timing.setAttribute("aria-label","任务耗时 "+duration);
    timing.appendChild(panelUi.icon("clock",14));
    timing.appendChild(panelUi.element("span","resultDuration",duration));
    footer.appendChild(timing);
  }
  card.appendChild(footer);
  const row=panelUi.element("div","resultIcons");
  card.appendChild(row);
  Object.assign(entry,{card,preview,caption,resultRow:row});
  const firstButton=historyButtons.length;
  resultIcon(row,"place","置入当前文档",()=>guarded(()=>importImage(entry,false)));
  resultIcon(row,"file","打开为新文档",()=>guarded(()=>importImage(entry,true)));
  resultIcon(row,"save","保存原图",()=>guarded(()=>saveImage(entry)));
  if(!runninghub.APPS[sourceMode])mountUpscaleShortcut(entry,row);
  const tools=panelUi.element("div","resultTools");
  tools.style.display="none";
  const more=resultIcon(row,"more","更多操作",()=>toggleTools(tools,more));
  more.setAttribute("aria-expanded","false");
  tools.appendChild(panelUi.element("p","hint resultMeta",summary));
  if(prompt){
    tools.appendChild(panelUi.element("p","resultPrompt",prompt));
    const extras=panelUi.element("div","resultExtras");
    const reuse=panelUi.element("button","small","复用提示词");
    reuse.addEventListener("click",()=>reusePrompt(entry));
    extras.appendChild(reuse);
    tools.appendChild(extras);
    historyButtons.push(reuse);
  }
  card.appendChild(tools);
  if(snapshot && sourceMode==="img2img" && batchIndex>0){
    entry.placeAtSource=button(card,"贴回原位",()=>pastePending(entry));
    entry.placeAtSource.className="wide";
  }
  entry.buttons=historyButtons.slice(firstButton);
  history.unshift(entry);
  $("history").insertBefore(card,$("history").firstChild);
  cleanup.bind(entry);
  try {
    await new Promise(resolve=>setTimeout(resolve,0));
    const inspect=sourceMode==="edit" && snapshot?.editFit && snapshot.edgeSamples && snapshot.percent
      ? image=>{snapshot.correction=require("./edit-alignment.js").estimate(snapshot.edgeSamples,image,snapshot);}
      : null;
    const thumb=require("./preview.js").thumbnail(next.bytes,640,inspect);
    entry.previewFile=await writeTemp(thumb.bytes,"png");
    entry.thumbAspect=thumb.height/thumb.width;
    sizePreview(entry,card.getBoundingClientRect().width);
    preview.style.maxHeight="360px";
  } catch (_) {
    entry.previewFailed=true;
    preview.style.display="none";
    caption.textContent="预览不可用，可保存原图";
    cleanup.refresh();
  }
  refreshPreviews();
  return entry;
}
let previewRefreshTimer=null;
function sizePreview(entry,width){
  if(!entry.thumbAspect)return;
  const height=Math.max(90,Math.min(360,Math.round((width||260)*entry.thumbAspect)));
  if(entry.previewHeight!==height){
    entry.preview.style.height=height+"px";
    entry.previewHeight=height;
  }
}
function releasePreview(entry){
  entry.previewWanted=false;
  if(!entry.previewLoaded)return;
  entry.previewLoaded=false;
  // In some hosts an empty src is resolved to the panel document URL.
  // Track availability separately so scrolling back always restores it.
  if(entry.preview.removeAttribute)entry.preview.removeAttribute("src");
  else entry.preview.src="";
}
function schedulePreviews() {
  if(!panelVisible || previewRefreshTimer!=null)return;
  previewRefreshTimer=setTimeout(()=>{previewRefreshTimer=null;refreshPreviews();},100);
}
async function refreshPreviews() {
  if(!panelVisible)return;
  const viewport=$("scrollArea").getBoundingClientRect();
  for(const entry of history.slice()) {
    if(!panelVisible)return;
    if(entry.removed)continue;
    const bounds=entry.card.getBoundingClientRect();
    sizePreview(entry,bounds.width);
    const visible=bounds.bottom>=viewport.top-100 && bounds.top<=viewport.bottom+100;
    entry.previewWanted=visible;
    if(!visible){releasePreview(entry);continue;}
    if(!entry.previewFile || entry.previewLoaded || entry.previewLoading)continue;
    entry.previewLoading=true;
    try {
      const bytes=new Uint8Array(await entry.previewFile.read({format:storage.formats.binary}));
      if(panelVisible && entry.previewWanted && !entry.removed){
        entry.preview.src="data:image/png;base64,"+core.encode(bytes);
        entry.previewLoaded=true;
      }
    } catch (_) {} finally {entry.previewLoading=false;}
  }
}
async function deleteResult(entry) {
  // Failed removal must not silently drop the last link to the original.
  await entry.file.delete();
  entry.removed=true;
  if(entry.previewFile)try{await entry.previewFile.delete();}catch(_){}
  const index=history.indexOf(entry);
  if(index!==-1)history.splice(index,1);
  $("history").removeChild(entry.card);
  for(const button of entry.buttons){
    const i=historyButtons.indexOf(button);
    if(i!==-1)historyButtons.splice(i,1);
  }
  entry.snapshot=null;
  releasePreview(entry);
  schedulePreviews();
}
// Only edit and upscale may use an implicit selection. A pure text request
// never snapshots a visible marquee, even in an open Photoshop document.
async function runWithSelection() {
  if(mode==="generate")return generate();
  const action=mode==="edit"?editSelection:()=>startUpscale(null);
  if(references.length || !ps.app.documents.length || !ps.app.activeDocument.selection.bounds) return action();
  const snapshot=await selectionEdit.capture(Number($("blendPercent").value),mode==="edit" && !$("transparent").checked);
  const data=snapshot.image;delete snapshot.image;
  const bytes=core.decode(data.split(",")[1]);
  const file=await writeTemp(bytes,"jpeg");
  const implicit={file,data,snapshot,name:"选区",length:bytes.length};
  const previousTarget=upscaleReference;
  references=[implicit];upscaleReference=implicit;
  try {return await action();}
  finally {
    references=[];upscaleReference=previousTarget;
    try{await file.delete();}catch(_){}
  }
}
async function pastePending(entry) {
  if (!entry.snapshot) return;
  phase("贴回选区");
  // Preserve the marker in case a batch alternative was already placed.
  if (!entry.snapshot.pasteToken) entry.snapshot.pasteToken = "#" + Date.now().toString(36) + Math.random().toString(36).slice(2,8);
  let result;
  try { result = await selectionEdit.paste(entry.file, entry.snapshot); }
  catch (err) { throw new Error("结果已保留，贴回未完成：" + (err && err.message ? err.message : "Photoshop 未提供错误详情") + " 可从结果区手动置入。"); }
  const original=entry.snapshot;
  const doc=Array.from(ps.app.documents).find(item=>item.id===original.documentID);
  if(doc && doc.activeHistoryState)for(const other of history) {
    if(entry.batchTaskID && other.batchTaskID===entry.batchTaskID && other!==entry && other.snapshot && other.snapshot.documentID===original.documentID && other.snapshot.historyID===original.historyID)
      other.snapshot.historyID=doc.activeHistoryState.id;
  }
  if(doc && doc.activeHistoryState && runninghubTask && entry.batchTaskID===runninghubTask.taskId && runninghubTask.snapshot && runninghubTask.snapshot.historyID===original.historyID)
    runninghubTask.snapshot.historyID=doc.activeHistoryState.id;
  entry.snapshot = null;
  if(entry.placeAtSource)entry.placeAtSource.style.display="none";
  status(result && result.selectionWarning ? "已贴回；原选区未恢复，请重新框选。" : result && result.alreadyPlaced ? "已确认结果在原文档中，无需重复贴回。" : "已贴回。",!!(result && result.selectionWarning));
}
function cvKey() {
  const key = $("cvKey").value.trim();
  if (!key || /[^\x21-\x7e]/.test(key)) throw new Error("请先在账号设置填写智能超清 API Key，并开通该服务。");
  return key;
}
async function startUpscale(entry) {
  if (upscaleTask) throw new Error("已有超清任务待完成，请点击继续查询超清任务。");
  const key = cvKey();
  const options = {resolution, detail:Number($("detail").value)};
  let source = entry && entry.file, snapshot;
  if (!entry) {
    await refreshSelectionReference();
    if (!upscaleReference) throw new Error("请先使用选区参考、上传图片或粘贴图片，并选择超清对象。");
    source = upscaleReference.file;
    snapshot = validSnapshot(upscaleReference);
  }
  phase("准备图片");
  const image = await imageFiles.jpeg(source,4096,4700000,true);
  const payload = upscale.body(image,options.resolution,options.detail);
  phase("提交超清");
  const startedAt = Date.now();
  const id = await upscale.submit(key,payload);
  upscaleTask = {id, snapshot, startedAt, label:"智能超清 · " + options.resolution.toUpperCase()};
  await resumeUpscale();
}
async function resumeUpscale() {
  if (!upscaleTask) return;
  const key = cvKey(), task = upscaleTask;
  const started = Date.now();
  protectDocument(task.snapshot);
  const control = polling.create("upscale");
  pollControl = control;
  setBusy(true);
  try {
    for (let attempt=0; attempt<120 && Date.now()-started<600000 && !control.cancelled; attempt++) {
      phase("超清中");
      let next;
      try { next = await upscale.query(key,task.id,undefined,control.controller.signal); }
      catch(error) { if(control.cancelled)return; if(error.terminal) upscaleTask=null; throw queryFailure(error); }
      if (control.cancelled) return;
      if (next) {
        phase("保存原图");
        const entry = await showResult(next,task.label,task.snapshot,Date.now()-task.startedAt,"","upscale");
        upscaleTask = null;
        if (entry.snapshot) await pastePending(entry);
        else status("");
        return;
      }
      await polling.delay(control,5000);
    }
    if (!control.cancelled) status("超清仍在处理，可点击继续查询原任务，不会重复提交。",true);
  } finally { if (pollControl === control) pollControl = null; }
}
async function editSelection() {
  const apiKey = $("apiKey").value.trim();
  if (!apiKey || /\s/.test(apiKey)) throw new Error("请先填写有效的 API Key。");
  if (!references.length) throw new Error("图像编辑需要参考图，请使用选区参考或上传图片。");
  await refreshSelectionReference();
  const selectionIndex = references.findIndex(r=>r.snapshot);
  const snapshot = selectionIndex < 0 ? null : validSnapshot(references[selectionIndex]);
  const userPrompt = $("prompt").value.trim();
  const input = fixedInput({prompt:userPrompt,transparent:$("transparent").checked,watermark:false,images:references.map(r=>r.data)});
  const body = snapshot ? editLogic.request(core,{...input,images:input.images.filter((_,i)=>i!==selectionIndex)},{...snapshot,image:references[selectionIndex].data},selectionIndex) : core.buildRequest(input);
  if (!snapshot && !input.transparent) body.background = "opaque";
  if (!snapshot) body.prompt="图1是编辑主体，图2及后续图片是补充参考。按用户要求编辑图1，只输出编辑结果。"+body.prompt;
  const started = Date.now();
  protectDocument(snapshot);
  phase("编辑中");
  const next=await core.generate(apiKey,body);
  phase("保存结果");
  if(snapshot && !input.transparent)snapshot.editFit=true;
  const entry = await showResult(next, "图像编辑", snapshot, Date.now()-started, userPrompt, "edit");
  if(snapshot) await pastePending(entry);
  else status("");
}
async function importImage(entry, asNewDocument) {
  const targetId = !asNewDocument && ps.app.documents.length ? ps.app.activeDocument.id : null;
  if (!asNewDocument && !targetId) throw new Error("请先打开一个文档，或选择“打开为新文档”。");
  const file = entry.file;
  {
    await ps.core.executeAsModal(async () => {
      if (asNewDocument) { await ps.app.open(file); return; }
      const target = Array.from(ps.app.documents).find(doc => doc.id === targetId);
      if (!target) throw new Error("目标文档已关闭，请重新选择置入目标。");
      ps.app.activeDocument = target;
      const responses = await ps.action.batchPlay([{
        _obj: "placeEvent", null: { _path: fs.createSessionToken(file), _kind: "local" },
        linked: false, freeTransformCenterState: { _enum: "quadCenterState", _value: "QCSAverage" },
        _options: { dialogOptions: "dontDisplay" }
      }], {});
      if (responses[0] && responses[0]._obj === "error") throw new Error("Photoshop 无法置入图片，请尝试打开为新文档。");
      if (target.activeLayers.length) target.activeLayers[0].name = "PS编辑助手 · 生成图像";
    }, { commandName: asNewDocument ? "打开 PS编辑助手图像" : "置入 PS编辑助手图像" });
    status(asNewDocument ? "已打开为新文档。" : "已置入新智能对象图层，可继续移动和缩放。");
  }
}
async function saveImage(entry) {
  const file = await fs.getFileForSaving("ark-" + Date.now() + "." + entry.type, { types: [entry.type] });
  if (!file) return;
  await file.write(await entry.file.read({ format: storage.formats.binary }), { format: storage.formats.binary });
  status("图片已保存到所选位置。");
}
function showMaskSummary() {
  const mask=advancedSource && advancedSource.mask;
  const thumb=$("inpaintThumbnail");
  thumb.style.display=mask?"block":"none";
  thumb.src=mask?mask.thumbnail:"";
  $("inpaintEdit").textContent=mask?"编辑蒙版":"绘制蒙版";
  $("inpaintMaskName").textContent=mask ? "已保存 · "+mask.width+" × "+mask.height : "黑色重绘，白色保留";
}
async function releaseAdvanced(source) {
  if(!source)return;
  for(const file of [source.file,source.mask && source.mask.file]) {
    if(file)try { await file.delete(); } catch (_) {}
  }
}
async function chooseAdvancedSource(bytes, name, snapshot=null) {
  const type = core.imageType(bytes);
  if (bytes.length > 30 * 1024 * 1024) throw new Error("输入图片不能超过 30MB。");
  const file = await writeTemp(bytes,type);
  const previous = advancedSource;
  advancedSource = {file, type, name, snapshot, mask:null};
  showMaskSummary();
  $("advancedSourceName").textContent=name;
  const image=$("advancedSourcePreview");
  image.src="";
  try {
    // Keep the full-size source on disk. Only the dialog needs a large image.
    image.src = snapshot ? "data:image/png;base64,"+core.encode(require("./preview.js").thumbnail(bytes,448).bytes)
      : "data:image/jpeg;base64,"+await imageFiles.jpeg(file,320,220000,false);
    $("advancedMaskStage").style.display="block";
  } catch (_) { $("advancedMaskStage").style.display="none"; }
  await releaseAdvanced(previous);
}
function advancedPercent() {
  return Number($(advancedApp && advancedApp.id==="inpaint"?"inpaintBlendPercent":"advancedBlendPercent").value);
}
async function openInpaintMask() {
  if(!advancedApp || advancedApp.id!=="inpaint")return;
  if(library)library.dismiss();
  if(!advancedSource) {
    if(ps.app.documents.length && ps.app.activeDocument.selection.bounds)await advancedSelection();
    else throw Error("请先选取画布区域、上传或粘贴图片。");
  }
  const source=advancedSource;
  if(source.snapshot && selectionIsNewer(source.snapshot)) {
    if(source.mask)throw Error("画布选区已变化，原蒙版仍保留。请还原选区，或点击「使用画布选区」重新取图。");
    await advancedSelection();
    return editSourceMask(advancedSource);
  }
  return editSourceMask(source);
}
async function editSourceMask(source) {
  if(source.snapshot)validSnapshot(source,advancedPercent());
  const bytes=new Uint8Array(await source.file.read({format:storage.formats.binary}));
  const input=maskEditor.dimensions(bytes);
  const {width,height}=maskEditor.frame(input.width,input.height);
  const previous=source.mask;
  const strokes=await maskDialog.edit({
    document,width,height,strokes:previous?previous.strokes:[],
    image:input.width*input.height>9000000 || bytes.length>9*1024*1024
      ? "data:image/jpeg;base64,"+await imageFiles.jpeg(source.file,1600,4000000,false)
      : "data:image/"+source.type+";base64,"+core.encode(bytes)
  });
  if(!strokes)return;
  if(source!==advancedSource)throw Error("输入图已变化，请重新绘制蒙版。");
  status("正在保存黑白蒙版…");
  const gray=maskEditor.gray(width,height,strokes);
  if(gray.indexOf(0)<0)throw Error("蒙版没有重绘区域，请用画笔标出需要修改的部分。");
  const png=maskEditor.encodeGray(width,height,gray);
  if(png.length>30*1024*1024)throw Error("蒙版超过 30MB，请缩小输入图像。");
  const scale=Math.min(1,128/Math.max(width,height));
  const w=Math.max(1,Math.round(width*scale)),h=Math.max(1,Math.round(height*scale));
  const thumbnail="data:image/png;base64,"+core.encode(maskEditor.encodeGray(w,h,maskEditor.gray(w,h,strokes)));
  // Commit only after a successful write. Cancel and I/O errors keep the last file.
  const file=await writeTemp(png,"png");
  source.mask={file,strokes,width,height,thumbnail};
  showMaskSummary();
  if(previous)try { await previous.file.delete(); } catch (_) {}
  status("蒙版已保存在本次输入中，开始局部重绘时才会提交。");
}
async function advancedSelection() {
  const snapshot = await selectionEdit.capture(advancedPercent());
  const compatibility=snapshot.captureMode==="compatibility";
  const bytes = core.decode(snapshot.image.split(",")[1]);
  delete snapshot.image;
  await chooseAdvancedSource(bytes, "画布选区", snapshot);
  if(!activeRun)status(compatibility ? "已选取画布区域（兼容快照模式）。" : "已选取画布区域。");
}
async function advancedUpload() {
  const file = await pickImageFiles(false);
  if (!file || (Array.isArray(file) && !file.length)) return;
  const bytes = await imageFiles.readInput(file);
  await chooseAdvancedSource(bytes, file.name);
  status("已选择图片。");
}
async function advancedPaste() {
  const bytes = await clipboardBytes();
  if (!bytes) throw new Error("剪贴板中没有可用图片，请重新截图后点击粘贴图片。");
  await chooseAdvancedSource(bytes, "粘贴图片");
  status("已从剪贴板选择图片。");
}
async function startRunninghub() {
  if (!advancedApp) throw new Error("请先选择高级应用。");
  if (!advancedSource) {
    if (ps.app.documents.length && ps.app.activeDocument.selection.bounds) await advancedSelection();
    else throw new Error("请先使用选区、上传或粘贴图片。");
  }
  if (advancedSource.snapshot && selectionIsNewer(advancedSource.snapshot)) {
    if(advancedApp.id==="inpaint" && advancedSource.mask)
      throw Error("选区已变化，未提交。原蒙版已保留，请还原选区或重新取图绘制。");
    await advancedSelection();
  }
  if ($("loraAdd").style.display==="block") throw new Error("请先保存新模型名称，或取消添加。");
  if (runninghubTask) throw new Error("已有任务待完成，可继续查询原任务。");
  if(advancedApp.id==="inpaint") {
    if(!advancedSource.mask)throw new Error("请点击「绘制蒙版」，标出重绘区域并保存。");
    if(!String($("inpaintPrompt").value||"").trim())throw new Error("请填写局部重绘提示词。");
    const denoise=Number($("inpaintDenoise").value);
    if(!Number.isFinite(denoise)||denoise<.05||denoise>1)throw new Error("降噪强度应在 0.05 至 1 之间。");
    if($("inpaintUseLora").checked)lora.name(loraPicker.selected);
  }
  if(advancedApp.loraNode && advancedApp.id!=="inpaint")lora.name(loraPicker.selected);
  if(advancedApp.id==="img2img") {
    const denoise=Number($("img2imgDenoise").value);
    if(!Number.isFinite(denoise)||denoise<.05||denoise>1)throw new Error("降噪强度应在 0.05 至 1 之间。");
  }
  const apiKey=runninghub.key($("rhKey").value);
  const snapshot=advancedSource.snapshot ? validSnapshot(advancedSource,advancedPercent()) : null;
  const mask=advancedApp.id==="inpaint"?advancedSource.mask:null;
  if(snapshot && mask)snapshot.paintStrokes=mask.strokes;
  const bytes=new Uint8Array(await advancedSource.file.read({format:storage.formats.binary}));
  // Read both files before uploading anything. The dialog never sends any data.
  let maskBytes;
  if(mask){
    maskBytes=new Uint8Array(await mask.file.read({format:storage.formats.binary}));
    const size=maskEditor.dimensions(maskBytes);
    if(core.imageType(maskBytes)!=="png" || size.width!==mask.width || size.height!==mask.height)
      throw Error("蒙版文件与画面尺寸不符，请重新保存。");
  }
  protectDocument(snapshot);
  phase("上传图片");
  const fileName=await runninghub.upload(apiKey,bytes,advancedSource.type);
  let options={loraName:loraPicker.selected,
    amount:Number.isInteger($("batchAmount").selectedIndex)?$("batchAmount").selectedIndex+1:1,
    denoise:Number($("img2imgDenoise").value)};
  if(mask){
    phase("上传蒙版");
    options={maskFileName:await runninghub.upload(apiKey,maskBytes,"png"),
      prompt:String($("inpaintPrompt").value||"").trim(),denoise:Number($("inpaintDenoise").value),
      loraName:loraPicker.selected,useLora:!!$("inpaintUseLora").checked};
  }
  phase("提交任务");
  const startedAt=Date.now();
  const taskId=await runninghub.submit(apiKey,advancedApp.id,fileName,options);
  runninghubTask={taskId,appId:advancedApp.id,label:advancedApp.name,snapshot,startedAt,
    prompt:options.prompt||"",completed:new Set(),entries:[]};
  await resumeRunninghub();
}
async function recoverRunninghub() {
  if (runninghubTask || !advancedApp) throw new Error("请先处理当前任务。");
  const taskId = runninghub.recoveryID($("recoverId").value);
  runninghub.key($("rhKey").value);
  // A historical result has no reliable Photoshop selection or document snapshot.
  runninghubTask = {taskId,appId:advancedApp.id,label:advancedApp.name + " · 取回",snapshot:null,
    startedAt:Date.now(),recovered:true,prompt:"",completed:new Set(),entries:[]};
  await resumeRunninghub();
}
async function resumeRunninghub() {
  if (!runninghubTask) return;
  const apiKey = runninghub.key($("rhKey").value), task = runninghubTask;
  const started = Date.now();
  protectDocument(task.snapshot);
  const control = polling.create("runninghub");
  pollControl = control;
  setBusy(true);
  try {
    for (let attempt=0; attempt<120 && Date.now()-started<600000 && !control.cancelled; attempt++) {
      phase(task.recovered?"查询任务":"处理中");
      let next;
      // Capture once when the model finishes. A recovered task ID has no
      // reliable start time; do not present its download time as generation.
      function downloading(index,total){
        if(!task.recovered && task.elapsedMs==null)task.elapsedMs=Date.now()-task.startedAt;
        task.total=total;
        taskReceipt("advancedReceipt",task);
        phase(total>1?"下载 "+(index+1)+" / "+total:"下载原图");
      }
      const receive = async (image,index,total) => {
        if(control.cancelled)throw Error("已暂停查询。");
        if(task.total==null)downloading(index,total);
        phase(total>1?"保存 "+(index+1)+" / "+total:"保存原图");
        const snapshot=task.snapshot ? {...task.snapshot} : null;
        const entry=await showResult(image,task.label+(total>1?" · "+(index+1)+" / "+total:""),snapshot,
          task.elapsedMs,task.prompt||"",task.appId,index);
        entry.batchTaskID=task.taskId;
        task.entries[index]=entry;
        // New batches stay above old ones, with their first output first.
        if(index>0) {
          const previous=task.entries.slice(0,index).reverse().find(item=>history.includes(item));
          if(previous)$("history").insertBefore(entry.card,previous.card.nextSibling);
        }
        task.completed.add(index);
        taskReceipt("advancedReceipt",task);
      };
      try { next = await runninghub.query(apiKey,task.taskId,task.appId,control.controller.signal,receive,task.completed,downloading); }
      catch (error) { if(control.cancelled)return; if (error.terminal) runninghubTask=null; throw queryFailure(error); }
      if (control.cancelled) return;
      if (next) {
        // Compatibility with single-image providers/test adapters.
        if(next.bytes)await receive(next,0,1);
        runninghubTask=null;
        const entry=task.entries[0];
        if (entry && entry.snapshot) {
          await pastePending(entry);
        } else status("");
        return;
      }
      await polling.delay(control,5000);
    }
    if (!control.cancelled) status("任务仍在处理，可继续查询原任务，不会重复提交。",true);
  } finally { if (pollControl === control) pollControl = null; }
}
function init() {
  if (!initialization) initialization=initializePanel();
  return initialization;
}
function promptMode() {
  if (advancedOpen) return advancedApp && advancedApp.id==="inpaint" ? "inpaint" : null;
  return mode==="upscale" ? null : mode;
}
async function initializePanel() {
  // The host mounts the HTML before the first show, not necessarily at require time.
  cleanup=mountResults();
  setBusy(true);
  try {
    try { await cleanupStaleResults(); } catch (_) {}
    try {
      const bytes = await storage.secureStorage.getItem(KEY);
      $("apiKey").value = Array.from(bytes).map(n => String.fromCharCode(n)).join("");
      $("keyState").textContent = "已读取本机安全保存的 API Key。";
    } catch (_) {}
    try {
      const bytes = await storage.secureStorage.getItem(CVKEY);
      $("cvKey").value = Array.from(bytes).map(n => String.fromCharCode(n)).join("");
    } catch (_) {}
    try {
      const bytes = await storage.secureStorage.getItem(RHKEY);
      $("rhKey").value = Array.from(bytes).map(n => String.fromCharCode(n)).join("");
    } catch (_) {}
    const layoutChanged=()=>{cleanup.disarm();library?.layoutChanged();schedulePreviews();};
    $("scrollArea").addEventListener("scroll",layoutChanged);
    window.addEventListener?.("resize",layoutChanged);
    window.addEventListener?.("blur",cleanup.disarm);
    ratioPicker=generation.mount({get:$,ui:panelUi,select(value){
      if(mode!=="generate"||busy)return;
      generateRatio=generation.ratio(value);
      ratioPicker.render(generateRatio);
    }});
    renderAdvancedApps();
    loraPicker=require("./lora-picker.js").mount({document,prefs:window.localStorage,ui:panelUi,apps:runninghub.APPS,status});
    drawAdvancedCrown();
    toggleAccount(!$("apiKey").value);
    $("toggleAccount").addEventListener("click", () => toggleAccount(!accountOpen));
    $("versionTrigger").addEventListener("click", versionActivated);
    $("versionTrigger").addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); versionActivated(); } });
    $("openRelease").addEventListener("click", openRelease);
    $("advancedToggle").addEventListener("click", () => toggleAdvanced(!advancedOpen));
    $("advancedToggle").addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); toggleAdvanced(!advancedOpen); } });
    $("advancedBack").addEventListener("click", () => toggleAdvanced(false));
    $("advancedSelection").addEventListener("click", () => guarded(advancedSelection));
    $("advancedUpload").addEventListener("click", () => guarded(advancedUpload));
    $("advancedPaste").addEventListener("click", () => guarded(advancedPaste));
    $("inpaintEdit").addEventListener("click",()=>guarded(openInpaintMask));
    panelUi.activate($("advancedRun"),()=>guarded(startRunninghub,$("advancedRun")));
    $("recoverToggle").addEventListener("click", () => {
      const open = $("recoverBox").style.display === "none";
      $("recoverBox").style.display = open ? "block" : "none";
      $("recoverToggle").textContent = open ? "收起任务查询" : "按任务 ID 取回结果";
      if (open) $("recoverId").focus();
    });
    $("recoverRun").addEventListener("click", () => guarded(recoverRunninghub,$("advancedRun")));
    $("advancedResume").addEventListener("click", () => guarded(resumeRunninghub,$("advancedRun")));
    $("advancedDiscard").addEventListener("click",()=>discardQuery("runninghub"));
    $("modeEdit").addEventListener("click", () => setMode("edit"));
    $("modeUpscale").addEventListener("click", () => setMode("upscale"));
    for (const size of ["4k","8k"]) $("res"+size).addEventListener("click",()=>{
      if (busy) return; resolution=size;
      for (const r of ["4k","8k"]) $("res"+r).className=r===size?"active":"";
    });
    $("discardUpscale").addEventListener("click",()=>discardQuery("upscale"));
    $("resumeUpscale").addEventListener("click",()=>{
      if(!upscaleTask || busy)return;
      setMode("upscale");
      return guarded(resumeUpscale,$("run"));
    });
    $("modeGenerate").addEventListener("click", () => setMode("generate"));
    $("saveKey").addEventListener("click", () => guarded(async () => {
      const credentials = [[KEY,$("apiKey").value.trim()],[CVKEY,$("cvKey").value.trim()],[RHKEY,$("rhKey").value.trim()]];
      if (!credentials.some(pair=>pair[1])) throw new Error("请至少填写一个服务的密钥。");
      for (const [,key] of credentials) if (key && /[^\x21-\x7e]/.test(key)) throw new Error("密钥不能包含空格或非英文字符。");
      for (const [name,key] of credentials) {
        if (key) await storage.secureStorage.setItem(name,key);
        else {
          let saved = false;
          try { saved = !!(await storage.secureStorage.getItem(name)); } catch (_) {}
          if (saved) await storage.secureStorage.removeItem(name);
        }
      }
      $("keyState").textContent = "已通过 Adobe 安全存储保存在此电脑。";
      toggleAccount(false);
      status("密钥已保存，准备就绪。");
    }));
    $("forgetKey").addEventListener("click", () => guarded(async () => {
      for (const name of [KEY,CVKEY,RHKEY]) {
        let exists = false;
        try { await storage.secureStorage.getItem(name); exists=true; } catch (_) {}
        if (exists) await storage.secureStorage.removeItem(name);
      }
      $("apiKey").value = ""; $("cvKey").value = ""; $("rhKey").value = "";
      $("keyState").textContent = "本次会话密钥已清空；可读取的已保存密钥已删除。";
      status("密钥已清除。");
    }));
    $("useSelection").addEventListener("click",()=>guarded(useSelection));
    $("pasteReference").addEventListener("click",()=>guarded(()=>pasteReference(false)));
    $("prompt").addEventListener("paste", event => {
      if (busy) return;
      const data = event.clipboardData;
      const hasImage = data && ((data.types && Array.from(data.types).some(t=>/^image\//.test(t))) || (data.items && Array.from(data.items).some(item=>/^image\//.test(item.type))));
      if (hasImage) { imagePasteEventAt = Date.now(); event.preventDefault(); guarded(()=>pasteReference(false,data)); }
    });
    // Some UXP builds do not dispatch paste to sp-textarea. The keyboard
    // path reads the Clipboard API without cancelling native text paste.
    $("prompt").addEventListener("keydown", async event => {
      if ((event.ctrlKey||event.metaKey) && String(event.key).toLowerCase()==="v" && !event.repeat && !busy) {
        const startedAt = Date.now();
        try {
          const bytes = await clipboardBytes(null,true);
          if (imagePasteEventAt >= startedAt) return;
          if (bytes && !busy) await guarded(async()=>{ await addReferenceBytes(bytes,"粘贴图片");status("已将剪贴板图片添加到参考图。"); });
        } catch (error) { status(error && error.message ? error.message : "剪贴板图片读取失败。",true); }
      }
    });
    $("addReference").addEventListener("click", () => guarded(pickReferences));
    $("clearReference").addEventListener("click", () => { if (!busy) { const removed=references; references = []; removed.forEach(ref=>ref.file.delete().catch(()=>{})); referenceState(); setBusy(false); } });
    panelUi.activate($("run"),()=>guarded(runWithSelection,$("run")));
    library = await promptPanel.mount({document,fs,status,isBusy:()=>busy,getMode:promptMode,
      prefs:window.localStorage,delay:setTimeout,repeat:setInterval,cancelRepeat:clearInterval});
  } finally { setBusy(false); setMode("edit"); }
}
function mountPanel(rootNode) {
  // Configure the actual host root, not only the authored HTML body's defaults.
  if (rootNode && rootNode.style) {
    rootNode.style.position = "relative";
    rootNode.style.height = "100vh";
    rootNode.style.width = "100%";
    rootNode.style.overflow = "hidden";
  }
}
entrypoints.setup({ panels: { arkCanvas: {
  create: mountPanel,
  show: async rootNode => {
    mountPanel(rootNode);
    panelVisible=true;
    await init();
    drawRun();
    refreshPreviews();
  },
  hide: () => {
    panelVisible=false;
    stopRunDisplay();
    if(previewRefreshTimer!=null)clearTimeout(previewRefreshTimer);
    previewRefreshTimer=null;
    cleanup?.reset();
    if(!activeRun)closeResultTools();
    library?.dismiss();
    for(const entry of history)releasePreview(entry);
  }
} } });
