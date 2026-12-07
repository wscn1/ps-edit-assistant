"use strict";
const DEFAULT = "Details slider_copy_000000700.safetensors";
const STORAGE_KEY = "runninghub-inpaint-lora-names-v1";
function name(value) {
  const result = String(value || "").trim();
  if (!result || result.length > 180 || /[\\/\x00-\x1f<>:"|?*]/.test(result) || result === "." || result === ".." || !/\.safetensors$/i.test(result)) {
    throw new Error("请输入 RunningHub 工作流中可用的 LoRA 文件名（.safetensors），不要填写路径。");
  }
  return result;
}
function load(store) {
  let saved;
  try { saved = JSON.parse(store.getItem(STORAGE_KEY) || "[]"); } catch (_) { saved = []; }
  const names = [DEFAULT];
  if (Array.isArray(saved)) for (const value of saved.slice(0, 30)) {
    try { const item = name(value); if (!names.includes(item)) names.push(item); } catch (_) {}
  }
  return names;
}
function save(store, names) {
  const unique = [DEFAULT];
  for (const value of names) {
    const item = name(value);
    if (!unique.includes(item)) unique.push(item);
  }
  store.setItem(STORAGE_KEY, JSON.stringify(unique.slice(1, 31)));
  return unique;
}
module.exports = {DEFAULT, STORAGE_KEY, name, load, save};
