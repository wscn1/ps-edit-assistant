"use strict";

// Each advanced app owns its API mapping. Add future apps here without
// changing the standard Seedream or smart-upscale request paths.
const APPS = Object.freeze({
  kandinsky: Object.freeze({
    id: "kandinsky",
    name: "Kandinsky 放大降噪",
    action: "放大降噪",
    route: "ai-app/2127567272897241089",
    inputNode: "1",
    outputNode: "9"
  }),
  zimage: Object.freeze({
    id: "zimage",
    name: "Z-Image 去伪存真",
    action: "高清洗图",
    route: "workflow/2090648367851466753",
    inputNode: "51",
    outputNode: "310"
  }),
  flux: Object.freeze({
    id: "flux",
    name: "FLUX 提质增速高清放大",
    action: "高清放大",
    route: "workflow/2068164749141037057",
    inputNode: "136",
    loraNode: "18",
    outputNode: "101"
  }),
  img2img: Object.freeze({
    id: "img2img", name: "FLUX 图生图", action: "图生图",
    route: "workflow/2094665887809892353", inputNode: "13",
    loraNode: "12", amountNode: "18", denoiseNode: "1", outputNode: "3",
    defaultLora: "F.1 Asian Girl亚洲人像_v1.0.safetensors"
  }),
  inpaint: Object.freeze({
    id: "inpaint",
    name: "FLUX 局部重绘",
    action: "局部重绘",
    route: "workflow/2129751681347973122",
    inputNode: "36",
    maskNode: "22",
    promptNode: "13",
    denoiseNode: "34",
    loraNode: "12",
    switchNode: "26",
    outputNode: "5"
  })
});
const API = "https://www.runninghub.cn/openapi/v2";
const MAX_RESULT_BYTES = 150 * 1024 * 1024;
async function request(url, options, signal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal) {
    if (signal.aborted) throw new Error("查询已暂停。");
    signal.addEventListener("abort",abort,{once:true});
  }
  const timer = setTimeout(abort,120000);
  try { return await fetch(url,{...options,signal:controller.signal}); }
  catch (error) {
    if (signal && signal.aborted) throw new Error("查询已暂停。");
    if (controller.signal.aborted) throw new Error("RunningHub 连接超时。若已提交任务，请先检查控制台或继续查询原任务，避免重复提交。");
    throw new Error("RunningHub 网络连接失败，请检查网络后重试。");
  } finally { clearTimeout(timer); if (signal) signal.removeEventListener("abort",abort); }
}

function key(value) {
  const result = String(value || "").trim();
  if (!result || /[^\x21-\x7e]/.test(result)) throw new Error("请在账号设置填写有效的 RunningHub API Key。");
  return result;
}
function app(id) {
  if (!Object.prototype.hasOwnProperty.call(APPS, id)) throw new Error("未知高级应用。");
  return APPS[id];
}
async function json(response, label) {
  if (!response.ok) throw new Error(label + "失败（HTTP " + response.status + "）。");
  const value = await response.json();
  if (value.code !== undefined && value.code !== 0) throw new Error(label + "失败：" + (value.message || value.msg || value.code));
  return value;
}
async function upload(apiKey, bytes, type) {
  const mime = type === "png" ? "image/png" : type === "jpeg" ? "image/jpeg" : null;
  if (!mime) throw new Error("RunningHub 仅接受 PNG 或 JPEG 图片。");
  const data = new FormData();
  data.append("file", new Blob([bytes], {type:mime}), "ps-edit-assistant." + (type === "jpeg" ? "jpg" : "png"));
  const response = await request(API + "/media/upload/binary", {method:"POST", headers:{Authorization:"Bearer " + key(apiKey)}, body:data});
  const result = await json(response, "上传图片");
  const fileName = result.data && result.data.fileName;
  if (typeof fileName !== "string" || !fileName || fileName.includes("..") || /^https?:/i.test(fileName)) throw new Error("RunningHub 未返回有效的图片文件名。");
  return fileName;
}
function inpaintNodes(selected, fileName, options) {
  if (!options || !options.maskFileName) throw new Error("请先绘制或上传局部重绘蒙版。");
  const prompt = String(options.prompt || "").trim();
  if (!prompt) throw new Error("请填写局部重绘提示词。");
  const denoise = Number(options.denoise);
  if (!Number.isFinite(denoise) || denoise < 0.05 || denoise > 1) throw new Error("降噪强度应在 0.05 至 1 之间。");
  const loraName = options.useLora === false ? require("./lora.js").DEFAULT : require("./lora.js").name(options.loraName);
  return [
    {nodeId:selected.inputNode,fieldName:"image",fieldValue:fileName},
    {nodeId:selected.maskNode,fieldName:"image",fieldValue:options.maskFileName},
    {nodeId:selected.promptNode,fieldName:"text",fieldValue:prompt},
    {nodeId:selected.denoiseNode,fieldName:"value",fieldValue:denoise},
    {nodeId:selected.loraNode,fieldName:"lora_name",fieldValue:loraName},
    {nodeId:selected.switchNode,fieldName:"select",fieldValue:options.useLora === false ? 2 : 1}
  ];
}
function workflowNodes(selected, fileName, options = {}) {
  if (selected.id === "inpaint") return inpaintNodes(selected,fileName,options);
  const nodes = [{nodeId:selected.inputNode,fieldName:"image",fieldValue:fileName}];
  if (selected.loraNode) nodes.push({nodeId:selected.loraNode,fieldName:"lora_name",fieldValue:require("./lora.js").name(options.loraName || selected.defaultLora || require("./lora.js").DEFAULT)});
  if (selected.amountNode) {
    const amount = Number(options.amount === undefined ? 1 : options.amount);
    if (!Number.isInteger(amount) || amount < 1 || amount > 4) throw new Error("生成数量须为 1、2、3 或 4 张。 ");
    nodes.push({nodeId:selected.amountNode,fieldName:"amount",fieldValue:amount});
  }
  if (selected.denoiseNode) {
    const denoise = Number(options.denoise === undefined ? 0.67 : options.denoise);
    if (!Number.isFinite(denoise) || denoise < 0.05 || denoise > 1) throw new Error("降噪强度须在 0.05 至 1 之间。");
    nodes.push({nodeId:selected.denoiseNode,fieldName:"denoise",fieldValue:denoise});
  }
  return nodes;
}
async function submit(apiKey, appId, fileName, options) {
  const selected = app(appId);
  const nodes = workflowNodes(selected,fileName,options || {});
  const body = {nodeInfoList:nodes,instanceType:"default",usePersonalQueue:false};
  const response = await request(API + "/run/" + selected.route, {method:"POST", headers:{Authorization:"Bearer " + key(apiKey),"Content-Type":"application/json"},body:JSON.stringify(body)});
  const result = await json(response, "提交任务");
  if (!result.taskId || result.status === "FAILED") throw new Error(result.errorMessage || "RunningHub 未返回任务 ID。");
  return String(result.taskId);
}
function recoveryID(value) {
  const taskId = String(value || "").trim();
  if (!/^[0-9]{15,24}$/.test(taskId)) throw new Error("请从 RunningHub 任务记录中复制数字任务 ID。");
  return taskId;
}
function resultURL(value) {
  // Validate the raw HTTPS authority independently of the host's URL implementation.
  // Preserve the path and signed query byte-for-byte. Never print them in errors.
  const match = typeof value === "string" && /^https:\/\/([a-z0-9.-]+)(?::443)?(?=\/|[?#]|$)/i.exec(value);
  if (!match || /[\s\\\x00-\x1f\x7f]/.test(value))
    throw new Error("RunningHub 结果地址格式异常，仅允许 HTTPS 图片地址。");
  const host = match[1].toLowerCase();
  const labels = host.split(".");
  if (host.length > 253 || !labels.every(part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part)))
    throw new Error("RunningHub 返回了无效的图片域名。");
  if (!(host === "rh-images-tos.xiaoyaoyou.com" || host.endsWith(".myqcloud.com") || host.endsWith(".tos-cn-beijing.volces.com")))
    throw new Error("RunningHub 已生成图片，但插件未允许此下载域名：" + host + "。请先在任务记录下载，不要重复生成。");
  return value;
}
async function query(apiKey, taskId, appId, signal, onImage, completed = new Set(), onDownload) {
  const selected = app(appId);
  const response = await request(API + "/query", {method:"POST",headers:{Authorization:"Bearer " + key(apiKey),"Content-Type":"application/json"},body:JSON.stringify({taskId})},signal);
  const result = await json(response, "查询任务");
  if (result.status === "FAILED") { const error = new Error(result.errorMessage || "RunningHub 任务失败。"); error.terminal = true; throw error; }
  if (result.status !== "SUCCESS") return null;
  const items = (result.results || []).filter(entry => String(entry.nodeId) === selected.outputNode && /^(png|jpg|jpeg)$/i.test(entry.outputType || ""));
  if (!items.length) { const error = new Error("任务完成，但未找到图片结果。"); error.terminal = true; throw error; }
  // Sequential download + persistence keeps only one original in JS memory.
  // On retry, skip outputs already saved by this task, preserving API order.
  if (onImage) {
    for (let index=0; index<items.length; index++) {
      if (completed.has(index)) continue;
      if (signal && signal.aborted) throw new Error("已暂停查询。");
      if (onDownload) onDownload(index,items.length);
      const image = await download(items[index],signal);
      await onImage(image,index,items.length);
      completed.add(index);
    }
    return {count:items.length};
  }
  if (selected.amountNode) {
    const images=[];
    for (const item of items) images.push(await download(item,signal));
    return images;
  }
  return download(items[0],signal);
}
async function download(item, signal) {
  const image = await request(resultURL(item.url),{},signal);
  if (!image.ok) throw new Error("下载放大结果失败（HTTP " + image.status + "）。可继续查询原任务。");
  const contentLength = Number(image.headers && image.headers.get("content-length"));
  if (contentLength > MAX_RESULT_BYTES) throw new Error("结果图片超过 150MB，无法载入插件。");
  const bytes = new Uint8Array(await image.arrayBuffer());
  if (bytes.length > MAX_RESULT_BYTES) throw new Error("结果图片超过 150MB，无法载入插件。");
  const type = require("./core.js").imageType(bytes);
  return {bytes,type};
}
module.exports = {APPS, key, app, upload, submit, query, recoveryID, resultURL, inpaintNodes, workflowNodes};
