"use strict";
function geometry(bounds, docWidth, docHeight, percent) {
  if (!bounds) throw new Error("请先使用矩形选框工具框选需要编辑的区域。");
  if (!Number.isFinite(percent) || percent < 0 || percent > 70 || percent % 5 !== 0) throw new Error("蒙版过渡比例须为 0%–70%，每档 5%。");
  const b = { left: Math.max(0, Math.floor(bounds.left)), top: Math.max(0, Math.floor(bounds.top)), right: Math.min(docWidth, Math.ceil(bounds.right)), bottom: Math.min(docHeight, Math.ceil(bounds.bottom)) };
  const width = b.right - b.left, height = b.bottom - b.top;
  if (![...Object.values(b), width, height].every(Number.isFinite) || width < 16 || height < 16) throw new Error("画布内选区至少为 16 × 16 像素。");
  if (width / height < 1 / 16 || width / height > 16) throw new Error("选区宽高比须在 1:16 至 16:1 之间。");
  return { bounds: b, width, height, percent };
}
function mask(width, height, percent) {
  geometry({ left: 0, top: 0, right: width, bottom: height }, width, height, percent);
  const output = new Uint8Array(width * height);
  if (percent === 0) { output.fill(255); return output; }
  const ramp = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
  for (let y = 0; y < height; y++) {
    const vertical = ramp(Math.min(y, height - 1 - y) / (height * percent / 100));
    for (let x = 0; x < width; x++) {
      const horizontal = ramp(Math.min(x, width - 1 - x) / (width * percent / 100));
      output[y * width + x] = Math.round(255 * horizontal * vertical);
    }
  }
  return output;
}
function request(core, input, snapshot, selectionIndex = 0) {
  const { fixedInput } = require("./config.js");
  const images = (input.images || []).slice();
  images.splice(selectionIndex, 0, snapshot.image);
  const body = core.buildRequest(fixedInput({ ...input, images }));
  body.background = input.transparent ? "transparent" : "opaque";
  const target = "图" + (selectionIndex + 1);
  const backgroundGuide = input.transparent ? "输出带透明背景的主体，保留自然的半透明边缘，不要补画原背景。" : "保持四周边缘内容连贯。";
  body.prompt = target + "是需要编辑的选区，其余图片是补充参考。按用户要求使用参考细节，只输出" + target + "的编辑结果。编辑" + target + "，保持原有构图、透视、光照，" + backgroundGuide + "保持与参考图相同的宽高比（" + snapshot.width + ":" + snapshot.height + "），不要增加边框，不要改变视角。仅执行以下编辑要求：" + body.prompt;
  return body;
}
function verifyTarget(doc, snapshot) {
  if (!doc || doc.id !== snapshot.documentID) throw new Error("原文档已关闭，结果已保留，可另存图片。");
  if (doc.width !== snapshot.documentWidth || doc.height !== snapshot.documentHeight || doc.activeHistoryState.id !== snapshot.historyID) throw new Error("原文档在生成期间发生变化，已停止自动贴回以防错位；结果仍可保存或手动置入。");
}
module.exports = { geometry, mask, request, verifyTarget };
