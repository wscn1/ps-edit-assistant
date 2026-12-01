"use strict";
const core = require("./core.js");
// UXP returns a MIME map; newer implementations may return ClipboardItems.
async function extract(content) {
  for (const item of (Array.isArray(content) ? content : [content])) {
    if (!item) continue;
    if (item.kind === "file" && item.getAsFile) {
      const file = item.getAsFile();
      if (file && /^image\/(png|jpeg)$/.test(file.type)) {
        const bytes = new Uint8Array(await file.arrayBuffer()); core.imageType(bytes); return bytes;
      }
    }
    if (item.items) { const nested = await extract(Array.from(item.items)); if (nested) return nested; }
    if (item.files) { const nested = await extract(Array.from(item.files)); if (nested) return nested; }
    if (item.type && /^image\/(png|jpeg)$/.test(item.type) && item.arrayBuffer) {
      const bytes = new Uint8Array(await item.arrayBuffer()); core.imageType(bytes); return bytes;
    }
    for (const mime of ["image/png","image/jpeg"]) {
      let value = item[mime];
      if (!value && item.types && Array.from(item.types).includes(mime) && item.getType) value = await item.getType(mime);
      if (!value) continue;
      let bytes;
      if (typeof value === "string") bytes = core.decode(value.replace(/^data:image\/[^;]+;base64,/,""));
      else if (value.arrayBuffer) bytes = new Uint8Array(await value.arrayBuffer());
      else if (ArrayBuffer.isView(value)) bytes = new Uint8Array(value.buffer,value.byteOffset,value.byteLength);
      else if (value instanceof ArrayBuffer) bytes = new Uint8Array(value);
      else throw new Error("剪贴板图片格式不受支持，请使用上传图片。");
      core.imageType(bytes);
      return bytes;
    }
  }
  return null;
}
function hasText(content) {
  return (Array.isArray(content) ? content : [content]).some(item=>item && (item["text/plain"] || (item.types && Array.from(item.types).includes("text/plain")) || (item.items && Array.from(item.items).some(part=>part.type==="text/plain"))));
}
module.exports = { extract, hasText };
