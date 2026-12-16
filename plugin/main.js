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
let library;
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
let inpaintStrokes = [];
let activeStroke = null;
let loraNames = [lora.DEFAULT];
let selectedLora = lora.DEFAULT;
const loraSelections = {};
let runninghubTask = null;
let pollControl = null;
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
function status(text, error) { $("status").textContent = text; $("status").className = error ? "error" : ""; }
function toggleAccount(open) {
  accountOpen = open;
  $("accountPanel").style.display = open ? "block" : "none";
  $("toggleAccount").textContent = open ? "收起账号" : "账号设置";
}
function toggleAdvanced(open) {
  if (busy) return;
  if (library) library.dismiss();
  advancedOpen = open;
  $("standardPanel").style.display = open ? "none" : "block";
  $("advancedPanel").style.display = open ? "block" : "none";
  $("advancedToggle").setAttribute("aria-pressed", open ? "true" : "false");
}
function selectAdvancedApp(id) {
  if (busy) return;
  if (library) library.dismiss();
  advancedApp = runninghub.app(id);
  $("recoverBox").style.display = "none";
  $("recoverToggle").textContent = "按任务 ID 取回结果";
  $("recoverId").value = "";
  $("advancedTitle").textContent = advancedApp.name;
  $("advancedWork").style.display = "block";
  $("advancedRun").textContent = "开始" + advancedApp.action;
  $("inpaintOptions").style.display = id === "inpaint" ? "block" : "none";
  $("advancedMaskOverlay").style.display = id === "inpaint" ? "block" : "none";
  $("loraOptions").style.display = ["inpaint","flux","img2img"].includes(id) ? "block" : "none";
  $("loraToggle").style.display = id === "inpaint" ? "flex" : "none";
  $("batchOptions").style.display = id === "img2img" ? "block" : "none";
  $("img2imgOptions").style.display = id === "img2img" ? "block" : "none";
  const fallback = advancedApp.defaultLora || lora.DEFAULT;
  if (!loraNames.includes(fallback)) loraNames.push(fallback);
  let saved; try { saved=window.localStorage.getItem("lora-selected-"+id); } catch (_) {}
  selectedLora = loraSelections[id] || (loraNames.includes(saved) ? saved : fallback);
  $("loraAdd").style.display="none";
  renderLoraNames();
  setTimeout(syncMaskOverlay,0);
  $("advancedBlendLabel").textContent = id === "inpaint" ? "笔触边缘过渡" : "贴回边缘过渡";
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
  mode = next;
  for (const [id, value] of [["modeEdit","edit"],["modeGenerate","generate"],["modeUpscale","upscale"]]) {
    $(id).className = mode === value ? "mode active" : "mode";
    $(id).setAttribute("aria-pressed", mode === value ? "true" : "false");
  }
  $("backgroundOptions").style.display = mode === "upscale" ? "none" : "block";
  $("upscaleOptions").style.display = mode === "upscale" ? "block" : "none";
  $("promptArea").style.display = mode === "upscale" ? "none" : "block";
  $("prompt").setAttribute("placeholder", mode === "edit" ? "例如：保持图1背景不变，参考图2的车辆细节修复图1车身。" : "描述画面，可用图1、图2指定参考内容…");
  referenceState();
  setBusy(false);
}
function setBusy(value) {
  busy = value;
  if (library) library.dismiss();
  ["loraSelect", "loraCancel", "batchAmount", "img2imgDenoise", "run", "modeUpscale", "cvKey", "rhKey", "detail", "res4k", "res8k", "modeEdit", "modeGenerate", "blendPercent", "advancedBlendPercent", "saveKey", "forgetKey", "addReference", "useSelection", "pasteReference", "clearReference", "prompt", "apiKey", "transparent", "advancedToggle", "advancedBack", "advancedSelection", "advancedUpload", "advancedPaste", "advancedRun", "inpaintPrompt", "inpaintDenoise", "inpaintBrush", "inpaintUseLora", "inpaintLoraName", "inpaintSaveLora", "inpaintRemoveLora", "inpaintUndo", "inpaintClear"].forEach(id => { $(id).disabled = value; });
  referenceButtons.forEach(button => { button.disabled = value; });
  advancedButtons.forEach(button => { button.disabled = value; });
  for(const button of $("inpaintLoraList").children)button.disabled=value;
  historyButtons.forEach(button => { button.disabled = value; });
  $("discardUpscale").style.display = upscaleTask ? "block" : "none";
  $("discardUpscale").disabled = !upscaleTask || (value && (!pollControl || pollControl.kind !== "upscale"));
  $("discardUpscale").textContent = value && pollControl && pollControl.kind === "upscale" ? "暂停查询（保留任务）" : "放弃任务记录";
  $("resumeUpscale").disabled = value || !upscaleTask;
  $("resumeUpscale").style.display = upscaleTask ? "block" : "none";
  $("recoverToggle").style.display = runninghubTask ? "none" : "block";
  if (runninghubTask) {
    $("recoverBox").style.display = "none";
    $("recoverToggle").textContent = "按任务 ID 取回结果";
  }
  $("recoverToggle").disabled = $("recoverId").disabled = $("recoverRun").disabled = !!value || !!runninghubTask;
  $("advancedResume").style.display = runninghubTask ? "block" : "none";
  $("advancedDiscard").style.display = runninghubTask ? "block" : "none";
  $("advancedResume").disabled = value || !runninghubTask;
  $("advancedDiscard").disabled = !runninghubTask || (value && (!pollControl || pollControl.kind !== "runninghub"));
  $("advancedDiscard").textContent = value && pollControl && pollControl.kind === "runninghub" ? "暂停查询（保留任务）" : "放弃任务记录";
  $("advancedRun").textContent = value ? "正在处理…" : "开始" + (advancedApp ? advancedApp.action : "处理");
  $("run").textContent = value ? "正在处理…" : mode === "edit" ? (references.some(r=>r.snapshot) ? "编辑并贴回选区" : "开始图像编辑") : mode === "upscale" ? "开始智能超清" : "生成图片";
}
function pausePoll(kind) {
  if (!polling.pause(pollControl,kind)) return false;
  status("已暂停查询，任务 ID 已保留，可稍后继续查询。服务端可能仍在处理。");
  return true;
}
async function guarded(action) {
  if (busy) return;
  setBusy(true);
  try { await action(); } catch (err) { status(err.message || "操作失败，请重试。", true); }
  finally { setBusy(false); }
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
  const snapshot=await selectionEdit.capture(Number($("blendPercent").value));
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
  const input = fixedInput({ prompt: userPrompt, transparent: $("transparent").checked, watermark: false, images: references.map(r => r.data) });
  const body = core.buildRequest(input);
  const started = Date.now();
  const timer = setInterval(() => status("正在生成 · " + Math.floor((Date.now() - started) / 1000) + " 秒\n可继续编辑 Photoshop；结果返回后手动置入。"), 1000);
  let next;
  try { next = await core.generate(apiKey, body, () => status("正在连接火山引擎…")); }
  finally { clearInterval(timer); }
  await showResult(next, "图像生成", null, Date.now()-started, userPrompt, "generate");
  status("生成完成。");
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
async function showResult(next, label, snapshot, elapsedMs, prompt = "", sourceMode = "upscale") {
  const file = await writeTemp(next.bytes, next.type);
  const entry = {file, type:next.type, label, snapshot, elapsedMs, prompt, sourceMode};
  history.unshift(entry);
  const card = document.createElement("div"); card.className = "resultCard";
  const title = document.createElement("p"); title.className = "hint";
  title.textContent = label + " · 耗时 " + (Math.max(0,elapsedMs)/1000).toFixed(1) + " 秒";
  card.appendChild(title);
  if (prompt) {
    const promptText = document.createElement("p"); promptText.className = "resultPrompt"; promptText.textContent = prompt; card.appendChild(promptText);
    const reuse = document.createElement("button"); reuse.className = "small reusePrompt"; reuse.textContent = "复用提示词";
    reuse.addEventListener("click", () => { if (busy) return; if(entry.sourceMode==="inpaint"){toggleAdvanced(true);selectAdvancedApp("inpaint");$("inpaintPrompt").value=entry.prompt;}else{toggleAdvanced(false);setMode(entry.sourceMode);$("prompt").value=entry.prompt;} status("提示词已填入，可继续修改。"); });
    card.appendChild(reuse); entry.reuse = reuse; historyButtons.push(reuse);
  }
  const preview = document.createElement("img"); preview.className = "resultPreview"; preview.alt = label;
  preview.addEventListener("load",schedulePreviews);
  card.appendChild(preview);
  const row = document.createElement("div"); row.className = "resultActions"; card.appendChild(row);
  entry.card = card; entry.preview = preview; entry.title = title; entry.buttons = [];
  const firstButton = historyButtons.length;
  button(row,"置入",()=>importImage(entry,false));
  button(row,"新文档",()=>importImage(entry,true));
  button(row,"保存",()=>saveImage(entry));
  if (!runninghub.APPS[entry.sourceMode]) button(row,"超清",()=>startUpscale(entry));
  if (snapshot) {
    entry.retry = button(row,"重试贴回",()=>pastePending(entry));
  }
  if (prompt) button(row,"收藏提示词",()=>library.fromResult(entry.prompt,entry.sourceMode));
  button(row,"删除",()=>deleteResult(entry));
  entry.buttons = historyButtons.slice(firstButton); if (entry.reuse) entry.buttons.push(entry.reuse);
  $("history").insertBefore(card,$("history").firstChild);
  $("empty").style.display = "none";
  $("historyCount").textContent = "结果 · " + history.length;
  try {
    await new Promise(resolve=>setTimeout(resolve,0));
    const thumb=require("./preview.js").thumbnail(next.bytes);
    entry.previewFile=await writeTemp(thumb.bytes,"png");
    preview.style.height=Math.max(90,Math.round(260*thumb.height/thumb.width))+"px";
    preview.style.maxHeight="360px";
  } catch (_) { preview.style.display="none";title.textContent+=" · 预览不可用，可保存原图"; }
  refreshPreviews();
  return entry;
}
let previewRefreshTimer=null;
function schedulePreviews() {
  if(previewRefreshTimer!==null)return;
  previewRefreshTimer=setTimeout(()=>{previewRefreshTimer=null;refreshPreviews();},100);
}
async function refreshPreviews() {
  const viewport=$("scrollArea").getBoundingClientRect();
  for(const entry of history) {
    const bounds=entry.card.getBoundingClientRect();
    const visible=bounds.bottom>=viewport.top-100 && bounds.top<=viewport.bottom+100;
    entry.previewWanted=visible;
    if(!visible){entry.preview.src="";continue;}
    if(!entry.previewFile || entry.preview.src || entry.previewLoading)continue;
    entry.previewLoading=true;
    try {
      const bytes=new Uint8Array(await entry.previewFile.read({format:storage.formats.binary}));
      if(entry.previewWanted && history.includes(entry))entry.preview.src="data:image/png;base64,"+core.encode(bytes);
    } catch (_) {} finally {entry.previewLoading=false;}
  }
}
async function deleteResult(entry) {
  try { await entry.file.delete(); } catch (_) {}
  if(entry.previewFile)try{await entry.previewFile.delete();}catch(_){}
  const index=history.indexOf(entry);
  if(index!==-1)history.splice(index,1);
  $("history").removeChild(entry.card);
  for(const button of entry.buttons){
    const i=historyButtons.indexOf(button);
    if(i!==-1)historyButtons.splice(i,1);
  }
  entry.snapshot=null;
  entry.previewWanted=false;
  entry.preview.src="";
  refreshPreviews();
  $("historyCount").textContent=history.length ? "结果 · "+history.length : "结果";
  $("empty").style.display=history.length ? "none" : "block";
  status("");
}
// Empty reference input uses a fresh selection only for this operation.
// Keep it implicit so the next run can read the user's latest selection.
async function runWithSelection() {
  const action=mode === "edit" ? editSelection : mode === "upscale" ? ()=>startUpscale(null) : generate;
  if(references.length || !ps.app.documents.length || !ps.app.activeDocument.selection.bounds) return action();
  const snapshot=await selectionEdit.capture(Number($("blendPercent").value));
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
  // Keep this marker stable across retries, including a retry after Photoshop
  // committed the history step but the host did not return a clean response.
  if (!entry.snapshot.pasteToken) entry.snapshot.pasteToken = "#" + Date.now().toString(36) + Math.random().toString(36).slice(2,8);
  let result;
  try { result = await selectionEdit.paste(entry.file, entry.snapshot); }
  catch (err) { throw new Error("结果已保留，贴回未完成：" + (err && err.message ? err.message : "Photoshop 未提供错误详情") + " 可在对应结果下重试贴回，不会再次调用 API。"); }
  const original=entry.snapshot;
  const doc=Array.from(ps.app.documents).find(item=>item.id===original.documentID);
  if(doc && doc.activeHistoryState)for(const other of history) {
    if(entry.batchTaskID && other.batchTaskID===entry.batchTaskID && other!==entry && other.snapshot && other.snapshot.documentID===original.documentID && other.snapshot.historyID===original.historyID)
      other.snapshot.historyID=doc.activeHistoryState.id;
  }
  if(doc && doc.activeHistoryState && runninghubTask && entry.batchTaskID===runninghubTask.taskId && runninghubTask.snapshot && runninghubTask.snapshot.historyID===original.historyID)
    runninghubTask.snapshot.historyID=doc.activeHistoryState.id;
  entry.snapshot = null;
  if (entry.retry) entry.retry.style.display = "none";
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
  status("正在准备超清输入…");
  const image = await imageFiles.jpeg(source,4096,4700000,true);
  const payload = upscale.body(image,options.resolution,options.detail);
  status("正在提交智能超清…");
  const startedAt = Date.now();
  const id = await upscale.submit(key,payload);
  upscaleTask = {id, snapshot, startedAt, label:"智能超清 · " + options.resolution.toUpperCase()};
  await resumeUpscale();
}
async function resumeUpscale() {
  if (!upscaleTask) return;
  const key = cvKey(), task = upscaleTask;
  const started = Date.now();
  const control = polling.create("upscale");
  pollControl = control;
  setBusy(true);
  try {
    for (let attempt=0; attempt<120 && Date.now()-started<600000 && !control.cancelled; attempt++) {
      status("智能超清处理中 · " + Math.floor((Date.now()-started)/1000) + " 秒\n任务 " + task.id + "；请勿修改待贴回的原文档。");
      let next;
      try { next = await upscale.query(key,task.id,undefined,control.controller.signal); }
      catch(error) { if(control.cancelled)return; if(error.terminal) upscaleTask=null; throw error; }
      if (control.cancelled) return;
      if (next) {
        const entry = await showResult(next,task.label,task.snapshot,Date.now()-task.startedAt,"",task.appId);
        upscaleTask = null;
        if (entry.snapshot) await pastePending(entry);
        else status("超清完成。");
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
  const timer = setInterval(() => status("正在编辑选区 · " + Math.floor((Date.now() - started) / 1000) + " 秒\n请勿修改原文档。完成后自动贴回原位置。"), 1000);
  let next;
  try { next = await core.generate(apiKey, body); }
  finally { clearInterval(timer); }
  const entry = await showResult(next, "图像编辑", snapshot, Date.now()-started, userPrompt, "edit");
  if(snapshot) await pastePending(entry);
  else status("编辑完成。");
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
async function chooseAdvancedSource(bytes, name, snapshot=null) {
  const type = core.imageType(bytes);
  if (bytes.length > 30 * 1024 * 1024) throw new Error("输入图片不能超过 30MB。");
  const file = await writeTemp(bytes, type);
  const previous = advancedSource;
  advancedSource = {file, type, name, snapshot};
  inpaintStrokes=[];
  activeStroke=null;
  clearMaskMarks();
  $("inpaintMaskName").textContent="尚未绘制蒙版";
  $("advancedSourceName").textContent = name;
  try { $("advancedSourcePreview").src = snapshot ? "data:image/" + type + ";base64," + core.encode(bytes) : "data:image/jpeg;base64," + await imageFiles.jpeg(file,320,220000,false); $("advancedMaskStage").style.display = "block"; setTimeout(syncMaskOverlay,0); }
  catch (_) { $("advancedMaskStage").style.display = "none"; }
  if (previous) { try { await previous.file.delete(); } catch (_) {} }
}
async function advancedSelection() {
  const snapshot = await selectionEdit.capture(Number($("advancedBlendPercent").value));
  const compatibility=snapshot.captureMode==="compatibility";
  const bytes = core.decode(snapshot.image.split(",")[1]);
  delete snapshot.image;
  await chooseAdvancedSource(bytes, "画布选区", snapshot);
  status(compatibility ? "已选取画布区域（兼容快照模式）。" : "已选取画布区域。");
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
function clearMaskMarks() {
  const host=$("advancedMaskOverlay");
  while(host.firstChild)host.removeChild(host.firstChild);
}
function drawMaskPoint(point,size) {
  const host=$("advancedMaskOverlay"),rect=host.getBoundingClientRect();
  if(!rect.width||!rect.height)return;
  const diameter=Math.max(3,Math.min(rect.width,rect.height)*size/100);
  const mark=document.createElement("span");
  mark.className="paintMark";
  mark.style.width=diameter+"px";mark.style.height=diameter+"px";
  mark.style.left=(point.x*rect.width-diameter/2)+"px";
  mark.style.top=(point.y*rect.height-diameter/2)+"px";
  host.appendChild(mark);
}
function renderMaskMarks() {
  clearMaskMarks();
  for(const stroke of inpaintStrokes)for(const point of stroke.points)drawMaskPoint(point,stroke.size);
}
function syncMaskOverlay() {
  const image=$("advancedSourcePreview"),stage=$("advancedMaskStage"),overlay=$("advancedMaskOverlay");
  if(!image.naturalWidth || !image.naturalHeight || stage.style.display==="none")return;
  const box=image.getBoundingClientRect(),parent=stage.getBoundingClientRect();
  if(!box.width||!box.height)return;
  const innerWidth=Math.max(1,box.width-2),innerHeight=Math.max(1,box.height-2);
  const scale=Math.min(innerWidth/image.naturalWidth,innerHeight/image.naturalHeight);
  const width=image.naturalWidth*scale,height=image.naturalHeight*scale;
  overlay.style.left=(box.left-parent.left+1+(innerWidth-width)/2)+"px";
  overlay.style.top=(box.top-parent.top+1+(innerHeight-height)/2)+"px";
  overlay.style.width=width+"px";
  overlay.style.height=height+"px";
  renderMaskMarks();
}
function maskPointerPoint(event) {
  const rect=$("advancedMaskOverlay").getBoundingClientRect();
  if(!rect.width||!rect.height)return null;
  return maskEditor.point((event.clientX-rect.left)/rect.width,(event.clientY-rect.top)/rect.height);
}
function paintMask(event) {
  if(!activeStroke)return;
  const point=maskPointerPoint(event);
  if(!point)return;
  const previous=activeStroke.points[activeStroke.points.length-1];
  const rect=$("advancedMaskOverlay").getBoundingClientRect();
  const steps=previous?Math.max(1,Math.ceil(Math.hypot((point.x-previous.x)*rect.width,(point.y-previous.y)*rect.height)/Math.max(2,Math.min(rect.width,rect.height)*activeStroke.size/400))):1;
  for(let i=1;i<=steps;i++) {
    const next=previous?{x:previous.x+(point.x-previous.x)*i/steps,y:previous.y+(point.y-previous.y)*i/steps}:point;
    activeStroke.points.push(next);
    drawMaskPoint(next,activeStroke.size);
  }
  $("inpaintMaskName").textContent="已绘制 "+inpaintStrokes.length+" 笔";
}
function chooseLora(name) {
  selectedLora=name;
  if (advancedApp) {
    loraSelections[advancedApp.id]=name;
    try { window.localStorage.setItem("lora-selected-"+advancedApp.id,name); } catch (_) {}
  }
  $("loraAdd").style.display="none";
  renderLoraNames();
}
function renderLoraNames() {
  const host=$("inpaintLoraList");
  while(host.firstChild)host.removeChild(host.firstChild);
  for(const name of [...loraNames,"＋ 添加模型…"]) {
    const item=document.createElement("sp-menu-item");
    item.textContent=name;
    if(name===selectedLora)item.setAttribute("selected","");
    host.appendChild(item);
  }
  $("loraSelect").selectedIndex=Math.max(0,loraNames.indexOf(selectedLora));
  $("loraSelect").title=selectedLora;
  $("inpaintRemoveLora").style.display=selectedLora===lora.DEFAULT || selectedLora===(runninghub.APPS.img2img||{}).defaultLora ? "none":"block";
}
function saveLoraName() {
  const name=lora.name($("inpaintLoraName").value);
  if(!loraNames.includes(name)&&loraNames.length>=31)throw new Error("最多保存 30 个自定义模型，请先删除不再使用的名称。");
  loraNames=lora.save(window.localStorage,[...loraNames,name]);
  chooseLora(name);
  status("LoRA 名称已保存。");
}
function removeLoraName() {
  const name=selectedLora;
  if(name===lora.DEFAULT || name===(runninghub.APPS.img2img||{}).defaultLora)throw new Error("默认 LoRA 不可删除。");
  loraNames=lora.save(window.localStorage,loraNames.filter(item=>item!==name));
  for(const id of Object.keys(loraSelections))if(loraSelections[id]===name)delete loraSelections[id];
  chooseLora(advancedApp.defaultLora || lora.DEFAULT);
  status("已删除该 LoRA 名称。");
}
async function startRunninghub() {
  if (!advancedApp) throw new Error("请先选择高级应用。");
  if (!advancedSource) {
    if (ps.app.documents.length && ps.app.activeDocument.selection.bounds) await advancedSelection();
    else throw new Error("请先使用选区、上传或粘贴图片。");
  }
  if(advancedSource.snapshot && selectionIsNewer(advancedSource.snapshot)) {
    const hadPaint=advancedApp.id==="inpaint" && inpaintStrokes.length>0;
    await advancedSelection();
    if(hadPaint)throw new Error("当前选区已更新，请在新预览上重新绘制蒙版后提交。");
  }
  if ($("loraAdd").style.display==="block") throw new Error("请先保存新模型名称，或取消添加。");
  if (runninghubTask) throw new Error("已有任务待完成，可继续查询原任务。");
  if(advancedApp.id==="inpaint") {
    if(!inpaintStrokes.length)throw new Error("请先在图片上涂抹需要重绘的区域。");
    if(!String($("inpaintPrompt").value||"").trim())throw new Error("请填写局部重绘提示词。");
    const denoise=Number($("inpaintDenoise").value);
    if(!Number.isFinite(denoise)||denoise<.05||denoise>1)throw new Error("降噪强度应在 0.05 至 1 之间。");
    if($("inpaintUseLora").checked)lora.name(selectedLora);
  }
  if (advancedApp.loraNode && advancedApp.id!=="inpaint") lora.name(selectedLora);
  if (advancedApp.id==="img2img") {
    const denoise=Number($("img2imgDenoise").value);
    if(!Number.isFinite(denoise)||denoise<.05||denoise>1)throw new Error("降噪强度应在 0.05 至 1 之间。");
  }
  const apiKey = runninghub.key($("rhKey").value);
  const snapshot = advancedSource.snapshot ? validSnapshot(advancedSource,Number($("advancedBlendPercent").value)) : null;
  if(snapshot&&advancedApp.id==="inpaint") snapshot.paintStrokes=inpaintStrokes.map(stroke=>({size:stroke.size,points:stroke.points.map(point=>({...point}))}));
  const bytes = new Uint8Array(await advancedSource.file.read({format:storage.formats.binary}));
  const startedAt = Date.now();
  status("正在上传图片到 RunningHub…");
  const fileName = await runninghub.upload(apiKey, bytes, advancedSource.type);
  let inpaintOptions={loraName:selectedLora,amount:Number.isInteger($("batchAmount").selectedIndex) ? $("batchAmount").selectedIndex+1 : 1,denoise:Number($("img2imgDenoise").value)};
  if(advancedApp.id==="inpaint") {
    status("正在生成并上传局部重绘蒙版…");
    const maskBytes=maskEditor.encode(bytes,inpaintStrokes);
    if(maskBytes.length>30*1024*1024)throw new Error("蒙版超过 30MB，请缩小输入图像。");
    inpaintOptions={maskFileName:await runninghub.upload(apiKey,maskBytes,"png"),prompt:String($("inpaintPrompt").value||"").trim(),denoise:Number($("inpaintDenoise").value),loraName:selectedLora,useLora:!!$("inpaintUseLora").checked};
  }
  status("正在提交" + advancedApp.action + "任务…");
  const taskId = await runninghub.submit(apiKey, advancedApp.id, fileName, inpaintOptions);
  runninghubTask = {taskId,appId:advancedApp.id,label:advancedApp.name,snapshot,startedAt,prompt:inpaintOptions.prompt||"",completed:new Set(),entries:[]};
  await resumeRunninghub();
}
async function recoverRunninghub() {
  if (runninghubTask || !advancedApp) throw new Error("请先处理当前任务。");
  const taskId = runninghub.recoveryID($("recoverId").value);
  runninghub.key($("rhKey").value);
  // A historical result has no reliable Photoshop selection or document snapshot.
  runninghubTask = {taskId,appId:advancedApp.id,label:advancedApp.name + " · 取回",snapshot:null,
    startedAt:Date.now(),prompt:"",completed:new Set(),entries:[]};
  await resumeRunninghub();
}
async function resumeRunninghub() {
  if (!runninghubTask) return;
  const apiKey = runninghub.key($("rhKey").value), task = runninghubTask;
  const started = Date.now();
  const control = polling.create("runninghub");
  pollControl = control;
  setBusy(true);
  try {
    for (let attempt=0; attempt<120 && Date.now()-started<600000 && !control.cancelled; attempt++) {
      status(task.label + "处理中 · " + Math.floor((Date.now()-task.startedAt)/1000) + " 秒");
      let next;
      const receive = async (image,index,total) => {
        const snapshot=task.snapshot ? {...task.snapshot} : null;
        const entry=await showResult(image,task.label+(total>1?" · "+(index+1)+" / "+total:""),snapshot,Date.now()-task.startedAt,task.prompt||"",task.appId);
        entry.batchTaskID=task.taskId;
        task.entries[index]=entry;
        // New batches stay above old ones, with their first output first.
        if(index>0) {
          const previous=task.entries.slice(0,index).reverse().find(item=>history.includes(item));
          if(previous)$("history").insertBefore(entry.card,previous.card.nextSibling);
        }
        if(entry.retry)entry.retry.textContent="贴回原位";
      };
      try { next = await runninghub.query(apiKey,task.taskId,task.appId,control.controller.signal,receive,task.completed); }
      catch (error) { if(control.cancelled)return; if (error.terminal) runninghubTask=null; throw error; }
      if (control.cancelled) return;
      if (next) {
        // Compatibility with single-image providers/test adapters.
        if(next.bytes)await receive(next,0,1);
        runninghubTask=null;
        const entry=task.entries[0];
        if (entry && entry.snapshot) {
          await pastePending(entry);
        } else status(task.label + "完成，可置入当前文档。");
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
    $("scrollArea").addEventListener("scroll",()=>{if(library)library.layoutChanged();schedulePreviews();});
    window.addEventListener && window.addEventListener("resize",()=>{if(library)library.layoutChanged();schedulePreviews();syncMaskOverlay();});
    $("advancedSourcePreview").addEventListener("load",syncMaskOverlay);
    if(typeof ResizeObserver!=="undefined")new ResizeObserver(syncMaskOverlay).observe($("advancedMaskStage"));
    renderAdvancedApps();
    loraNames=lora.load(window.localStorage);
    $("inpaintLoraName").value=lora.DEFAULT;
    renderLoraNames();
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
    $("inpaintSaveLora").addEventListener("click",()=>guarded(saveLoraName));
    $("inpaintRemoveLora").addEventListener("click",()=>guarded(removeLoraName));
    $("loraToggleLabel").addEventListener("click",()=>{if(!busy)$("inpaintUseLora").checked=!$("inpaintUseLora").checked;});
    $("loraSelect").addEventListener("change",()=>{
      if(busy)return;
      const index=$("loraSelect").selectedIndex;
      if(index===loraNames.length) {
        $("loraAdd").style.display="block";$("inpaintLoraName").value="";
      } else if(loraNames[index])chooseLora(loraNames[index]);
    });
    $("loraCancel").addEventListener("click",()=>{if(!busy)chooseLora(selectedLora);});
    $("inpaintUndo").addEventListener("click",()=>{if(busy||!inpaintStrokes.length)return;inpaintStrokes.pop();renderMaskMarks();$("inpaintMaskName").textContent=inpaintStrokes.length?"已绘制 "+inpaintStrokes.length+" 笔":"尚未绘制蒙版";});
    $("inpaintClear").addEventListener("click",()=>{if(busy)return;inpaintStrokes=[];renderMaskMarks();$("inpaintMaskName").textContent="尚未绘制蒙版";});
    $("advancedMaskOverlay").addEventListener("pointerdown",event=>{
      if(busy||!advancedSource||!advancedApp||advancedApp.id!=="inpaint")return;
      activeStroke={size:Number($("inpaintBrush").value),points:[]};
      inpaintStrokes.push(activeStroke);
      if(event.target.setPointerCapture)event.target.setPointerCapture(event.pointerId);
      paintMask(event);
    });
    $("advancedMaskOverlay").addEventListener("pointermove",event=>paintMask(event));
    $("advancedMaskOverlay").addEventListener("pointerup",()=>{activeStroke=null;});
    $("advancedMaskOverlay").addEventListener("pointercancel",()=>{activeStroke=null;});
    $("advancedRun").addEventListener("click", () => guarded(startRunninghub));
    $("recoverToggle").addEventListener("click", () => {
      const open = $("recoverBox").style.display === "none";
      $("recoverBox").style.display = open ? "block" : "none";
      $("recoverToggle").textContent = open ? "收起任务查询" : "按任务 ID 取回结果";
      if (open) $("recoverId").focus();
    });
    $("recoverRun").addEventListener("click", () => guarded(recoverRunninghub));
    $("advancedResume").addEventListener("click", () => guarded(resumeRunninghub));
    $("advancedDiscard").addEventListener("click", () => { if (pausePoll("runninghub")) return; if (busy) return; runninghubTask=null;setBusy(false);status("已放弃任务记录；服务端任务仍可能执行和计费。"); });
    $("modeEdit").addEventListener("click", () => setMode("edit"));
    $("modeUpscale").addEventListener("click", () => setMode("upscale"));
    for (const size of ["4k","8k"]) $("res"+size).addEventListener("click",()=>{
      if (busy) return; resolution=size;
      for (const r of ["4k","8k"]) $("res"+r).className=r===size?"active":"";
    });
    $("discardUpscale").addEventListener("click",()=>{
      if (pausePoll("upscale")) return; if (busy) return; upscaleTask=null;setBusy(false);status("已放弃任务记录；服务端任务仍可能执行并计费。重新超清会创建新任务。");
    });
    $("resumeUpscale").addEventListener("click",()=>guarded(resumeUpscale));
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
    $("run").addEventListener("click", () => guarded(runWithSelection));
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
  show: async rootNode => { mountPanel(rootNode); await init(); refreshPreviews(); },
  hide: () => { if(library)library.dismiss();for(const entry of history){entry.previewWanted=false;entry.preview.src="";} }
} } });
