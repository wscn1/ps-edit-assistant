"use strict";
const generation = require("./generation.js");
const ENDPOINT = "https://ark.cn-beijing.volces.com/api/v3/images/generations";
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function encode(bytes) {
  const parts = [];
  for (let start = 0; start < bytes.length; start += 12288) {
    let chunk = "";
    for (let i = start; i < Math.min(start + 12288, bytes.length); i += 3) {
      const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
      chunk += alphabet[(n >>> 18) & 63] + alphabet[(n >>> 12) & 63] + (i + 1 < bytes.length ? alphabet[(n >>> 6) & 63] : "=") + (i + 2 < bytes.length ? alphabet[n & 63] : "=");
    }
    parts.push(chunk);
  }
  return parts.join("");
}
function decode(value) {
  if (typeof value !== "string" || !value.length || value.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error("返回的图片编码无效。");
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  const out = new Uint8Array(value.length / 4 * 3 - padding);
  let k = 0;
  for (let i = 0; i < value.length; i += 4) {
    const n = (alphabet.indexOf(value[i]) << 18) | (alphabet.indexOf(value[i + 1]) << 12) | ((alphabet.indexOf(value[i + 2]) & 63) << 6) | (alphabet.indexOf(value[i + 3]) & 63);
    out[k++] = (n >>> 16) & 255;
    if (k < out.length) out[k++] = (n >>> 8) & 255;
    if (k < out.length) out[k++] = n & 255;
  }
  return out;
}
function imageType(bytes) {
  if (bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v)) return "png";
  if (bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "jpeg";
  throw new Error("图片不是有效的 PNG 或 JPEG 文件。");
}
function normalizeModelId(value) {
  return String(value || "").replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g, "").trim();
}
function buildRequest(input) {
  const model = normalizeModelId(input.model);
  const prompt = String(input.prompt || "").trim();
  if (!model || !/^[A-Za-z0-9._-]+$/.test(model)) throw new Error("请填写模型 ID 或 ep- 接入点 ID，仅允许英文字母、数字、点、下划线和短横线；请勿包含引号或中间空格。");
  if (!prompt) throw new Error("请先描述要生成的画面。");
  const sizes = input.family === "4.0" ? ["1K", "2K", "4K"] : ["1K", "1.5K", "2K"];
  if (!["4.0", "5.0", "5.5"].includes(input.family) || !sizes.includes(input.size)) throw new Error("当前模型不支持所选尺寸。");
  if (input.transparent && input.family !== "5.5") throw new Error("本插件的透明背景生成功能仅适用于 Seedream 5.5。");
  const images = input.images || [];
  if (images.length > 10) throw new Error("最多选择 10 张参考图。");
  const body = { model, prompt, size: input.size, response_format: "b64_json", watermark: !!input.watermark };
  const aspectRatio = generation.ratio(input.aspectRatio);
  if (aspectRatio !== "auto") {
    if (input.family !== "5.5" || input.size !== "2K") throw new Error("当前模型不支持所选画幅。");
    body.size = generation.SIZES[aspectRatio];
  }
  if (images.length) body.image = images.length === 1 ? images[0] : images;
  if (input.family === "4.0") body.sequential_image_generation = "disabled";
  else body.output_format = "png";
  if (input.transparent) body.background = "transparent";
  return body;
}
function apiError(status, payload) {
  const hints = {401: "API Key 无效或已过期。",403: "没有模型调用权限，请检查模型开通状态。",429: "请求限流或额度不足，请稍后检查控制台。",400: "参数或图片不符合模型要求，请检查模型能力和参考图。"};
  const code = payload && payload.error && payload.error.code;
  return new Error((hints[status] || "服务请求失败，请稍后再试。") + " HTTP " + status + (typeof code === "string" && /^[\w.-]{1,100}$/.test(code) ? " · " + code : ""));
}
function generate(apiKey, body, onPending, xhrFactory) {
  if (!apiKey || /\s/.test(apiKey)) return Promise.reject(new Error("请填写有效的 API Key（不含空格）。"));
  return new Promise((resolve, reject) => {
    const xhr = xhrFactory ? xhrFactory() : new XMLHttpRequest();
    xhr.open("POST", ENDPOINT);
    xhr.timeout = 300000;
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.setRequestHeader("Authorization", "Bearer " + apiKey);
    xhr.onload = () => {
      let result;
      try { result = JSON.parse(xhr.responseText); } catch (_) { reject(new Error("服务返回了非 JSON 响应，请检查网络后重试。")); return; }
      if (!result || typeof result !== "object" || Array.isArray(result)) { reject(new Error("服务响应结构无效。")); return; }
      if (xhr.status < 200 || xhr.status >= 300 || result.error) { reject(apiError(xhr.status, result)); return; }
      const item = result.data && result.data[0];
      if (!item || item.error || !item.b64_json) { reject(new Error("未收到图片数据；请检查模型是否支持 Base64 返回格式。")); return; }
      try {
        const bytes = decode(item.b64_json);
        resolve({ bytes, type: imageType(bytes), base64: item.b64_json, size: item.size || "" });
      } catch (err) { reject(err); }
    };
    xhr.onerror = () => reject(new Error("网络连接失败，无法确认服务端是否已生成。请检查火山控制台后再重试。"));
    xhr.ontimeout = () => reject(new Error("等待超过 5 分钟。服务端可能仍在生成并计费，请检查控制台；插件不会自动重试。"));
    if (onPending) onPending();
    xhr.send(JSON.stringify(body));
  });
}
module.exports = { ENDPOINT, encode, decode, imageType, normalizeModelId, buildRequest, apiError, generate };
