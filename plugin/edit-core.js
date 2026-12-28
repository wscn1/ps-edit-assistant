"use strict";
function geometry(bounds, docWidth, docHeight, percent) {
  if (!bounds) throw new Error("请先使用矩形选框工具框选需要编辑的区域。");
  if (!Number.isInteger(percent) || percent < 0 || percent > 70) throw new Error("蒙版过渡比例须为 0%–70%，每档 1%。");
  const b = { left: Math.max(0, Math.floor(bounds.left)), top: Math.max(0, Math.floor(bounds.top)), right: Math.min(docWidth, Math.ceil(bounds.right)), bottom: Math.min(docHeight, Math.ceil(bounds.bottom)) };
  const width = b.right - b.left, height = b.bottom - b.top;
  if (![...Object.values(b), width, height].every(Number.isFinite) || width < 16 || height < 16) throw new Error("画布内选区至少为 16 × 16 像素。");
  if (width / height < 1 / 16 || width / height > 16) throw new Error("选区宽高比须在 1:16 至 16:1 之间。");
  return { bounds: b, width, height, percent };
}
function mask(width, height, percent) {
  return maskRows(width, height, percent, 0, height);
}
function maskRows(width, height, percent, startY, rows) {
  geometry({ left: 0, top: 0, right: width, bottom: height }, width, height, percent);
  if (!Number.isInteger(startY) || !Number.isInteger(rows) || startY < 0 || rows < 1 || startY + rows > height) throw new Error("蒙版分块范围无效。");
  const output = new Uint8Array(width * rows);
  if (percent === 0) { output.fill(255); return output; }
  const ramp = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
  for (let row = 0; row < rows; row++) {
    const y = startY + row;
    const vertical = ramp(Math.min(y, height - 1 - y) / (height * percent / 100));
    for (let x = 0; x < width; x++) {
      const horizontal = ramp(Math.min(x, width - 1 - x) / (width * percent / 100));
      output[row * width + x] = Math.round(255 * horizontal * vertical);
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
function placement(source, content, placed, frame) {
  const contentWidth = content.right - content.left;
  const contentHeight = content.bottom - content.top;
  const placedWidth = placed.right - placed.left;
  const placedHeight = placed.bottom - placed.top;
  if (![source.width,source.height,contentWidth,contentHeight,placedWidth,placedHeight].every(v=>Number.isFinite(v)&&v>0)) throw new Error("生成图像的画布或可见内容边界无效。");
  const currentX = placedWidth/contentWidth;
  const currentY = placedHeight/contentHeight;
  if (Math.abs(currentX/currentY-1)>0.03) throw new Error("置入图像的缩放比例异常，已停止贴回以免拉伸。");
  // Older hosts only expose visible bounds. Keep any transparent padding
  // relative to the embedded canvas, never stretch the visible subject to fit.
  const target = framePlacement({left:0,top:0,width:source.width,height:source.height},frame);
  const sx=target.scaleX/100, sy=target.scaleY/100;
  return {
    scaleX:target.scaleX/currentX,scaleY:target.scaleY/currentY,
    left:target.left+content.left*sx,top:target.top+content.top*sy,
    width:contentWidth*sx,height:contentHeight*sy
  };
}
function smartFrame(transform) {
  if (!Array.isArray(transform) || transform.length !== 8 || !transform.every(Number.isFinite)) return null;
  const [x0,y0,x1,y1,x2,y2,x3,y3] = transform;
  const width = x1-x0, height = y3-y0;
  if (width <= 0 || height <= 0 ||
      Math.max(Math.abs(y1-y0),Math.abs(y2-y3),Math.abs(x2-x1),Math.abs(x3-x0)) > Math.max(width,height)*0.001)
    return null;
  return {left:x0,top:y0,width,height};
}
// Match the exact selection only for small raster rounding differences.
// At most one pixel per side, and never force a different composition to fit.
function nearFrame(placed,frame) {
  const sx=frame.width/placed.width,sy=frame.height/placed.height;
  return Math.max(sx,sy)<=1.0025*Math.min(sx,sy) &&
    Math.max(placed.width*sy-frame.width,placed.height*sx-frame.height)<=2+1e-7;
}
function framePlacement(placed, frame) {
  if (!placed || ![placed.left,placed.top,placed.width,placed.height].every(Number.isFinite) ||
      placed.width <= 0 || placed.height <= 0) throw new Error("智能对象画布边界无效。");
  const scale = Math.max(frame.width/placed.width,frame.height/placed.height);
  let width=placed.width*scale,height=placed.height*scale,dx=0,dy=0;
  if(frame.editFit && nearFrame(placed,frame)) {
    width=frame.width;height=frame.height;
    const fix=frame.correction;
    if(frame.percent>0 && fix && [fix.scale,fix.dx,fix.dy].every(Number.isFinite) &&
       Math.abs(fix.scale-1)<=.00251 && Math.abs(fix.dx)+Math.abs(fix.scale-1)*width/2<=2 &&
       Math.abs(fix.dy)+Math.abs(fix.scale-1)*height/2<=2) {
      width*=fix.scale;height*=fix.scale;dx=fix.dx;dy=fix.dy;
    }
  }
  return {width,height,scaleX:width/placed.width*100,scaleY:height/placed.height*100,
    left:frame.bounds.left+(frame.width-width)/2+dx,top:frame.bounds.top+(frame.height-height)/2+dy};
}

// Photoshop may round a separate layer.scale / layer.translate to whole
// pixels. A single embedded placeEvent accepts fractional dimensions and
// offsets, relative to the initial auto-fit and the centre of the document.
function editPlacePlan(frame) {
  const fix=frame.correction;
  if(!frame.editFit || !frame.percent || !fix)return null;
  const source={left:0,top:0,width:fix.sourceWidth,height:fix.sourceHeight};
  if(![source.width,source.height,frame.documentWidth,frame.documentHeight].every(n=>Number.isInteger(n)&&n>0) ||
     !nearFrame(source,frame))return null;
  const target=framePlacement(source,frame);
  const fit=Math.min(1,frame.documentWidth/source.width,frame.documentHeight/source.height);
  return {target,scaleX:target.scaleX/fit,scaleY:target.scaleY/fit,
    dx:target.left+target.width/2-frame.documentWidth/2,dy:target.top+target.height/2-frame.documentHeight/2};
}
function refinePlacePlan(plan,actual) {
  const t=plan.target;
  const x=t.left-actual.left,y=t.top-actual.top,w=t.width-actual.width,h=t.height-actual.height;
  if(Math.max(Math.abs(x),Math.abs(y),Math.abs(x+w),Math.abs(y+h))<.02)return null;
  // Fit-on-place preferences, resolution and artboards may alter the starting
  // canvas. Derive the actual baseline from the first embedded object.
  return {target:t,scaleX:plan.scaleX*t.width/actual.width,scaleY:plan.scaleY*t.height/actual.height,
    dx:plan.dx+x+w/2,dy:plan.dy+y+h/2};
}
module.exports = { geometry, mask, maskRows, request, verifyTarget, placement, smartFrame, framePlacement, nearFrame,
  editPlacePlan, refinePlacePlan };
