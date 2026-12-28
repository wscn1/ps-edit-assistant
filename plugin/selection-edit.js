"use strict";
const ps = require("photoshop");
const { storage } = require("uxp");
const logic = require("./edit-core.js");
const maskEditor = require("./mask-editor.js");
function sameCrop(pixels,area,doc) {
  const b=pixels.sourceBounds;
  if(!b)return true;
  // Cached bounds use pyramid pixels, not full-resolution document pixels.
  const unit=2**(pixels.level||0),right=b.right??(b.left+b.width),bottom=b.bottom??(b.top+b.height);
  return b.left*unit===area.bounds.left && b.top*unit===area.bounds.top &&
    Math.min(doc.width,right*unit)===area.bounds.right && Math.min(doc.height,bottom*unit)===area.bounds.bottom;
}
async function captureComposite(doc, area, trackEdges) {
  if (!ps.imaging || !ps.imaging.getPixels || !ps.imaging.encodeImageData) return null;
  const scale = Math.min(1, 3000 / Math.max(area.width, area.height));
  const width = Math.max(1, Math.round(area.width * scale));
  const height = Math.max(1, Math.round(area.height * scale));
  let pixels;
  try {
    pixels = await ps.imaging.getPixels({
      documentID: doc.id, sourceBounds: area.bounds, targetSize: {width, height},
      colorSpace: "RGB", colorProfile: "sRGB IEC61966-2.1", componentSize: 8, applyAlpha: true
    });
    // getPixels can trim transparent margins. The source frame must stay exact
    // or the generated result would be placed against a different crop.
    if (!pixels || !pixels.imageData || pixels.imageData.width !== width || pixels.imageData.height !== height) return null;
    if (trackEdges && !sameCrop(pixels,area,doc)) return null;
    const encoded = await ps.imaging.encodeImageData({imageData:pixels.imageData,base64:true});
    if (typeof encoded !== "string" || !encoded.length) return null;
    if (encoded.length * 3 / 4 > 30 * 1024 * 1024) return null;
    const result={image:"data:image/jpeg;base64," + encoded};
    if(trackEdges && pixels.imageData.getData && Math.min(width,height)>=180) {
      try {
        const data=await pixels.imageData.getData({chunky:true});
        result.edgeSamples=require("./edit-alignment.js").prepare({width,height,data,components:pixels.imageData.components});
      } catch (_) { /* Alignment is optional. Preserve the valid encoded capture. */ }
    }
    return result;
  } catch (_) { return null; }
  finally { if (pixels && pixels.imageData) { try { pixels.imageData.dispose(); } catch (_) {} } }
}
function selectionContext(percent) {
  if (!ps.app.documents.length) throw new Error("请先打开需要编辑的图像。");
  const doc = ps.app.activeDocument;
  if (!doc.selection.bounds || !doc.selection.solid) throw new Error("请使用矩形选框工具（羽化设为 0）框选；边缘渐变由插件蒙版生成。");
  if (doc.mode !== ps.constants.DocumentMode.RGB) throw new Error("选区编辑目前支持 RGB 文档，请先转换文档模式。");
  return {doc, area:logic.geometry(doc.selection.bounds, doc.width, doc.height, percent),
    documentWidth:doc.width, documentHeight:doc.height, historyID:doc.activeHistoryState.id};
}
async function captureFull(percent, modalContext, trackEdges) {
  // Reading composite pixels needs no modal scope. Keeping it outside avoids
  // the workspace flash caused by entering Photoshop's modal UI state.
  const initial = selectionContext(percent);
  const image = await captureComposite(initial.doc, initial.area, trackEdges);
  if (image) {
    const current = selectionContext(percent);
    if (current.doc.id !== initial.doc.id || current.historyID !== initial.historyID ||
        current.documentWidth !== initial.documentWidth || current.documentHeight !== initial.documentHeight ||
        Object.keys(initial.area.bounds).some(key => current.area.bounds[key] !== initial.area.bounds[key]))
      throw new Error("读取选区期间原文档或选区发生变化，请重新使用选区参考。");
    return { ...initial.area, documentID: initial.doc.id, documentWidth: initial.documentWidth,
      documentHeight: initial.documentHeight, historyID: initial.historyID, ...image, captureMode:"direct" };
  }
  let snapshot;
  const fallback = async context => {
    const {doc,area} = selectionContext(percent);
    // Some Photoshop builds reject read-only Imaging calls outside a modal
    // scope. Retry there before opening any temporary document.
    if (doc.id!==initial.doc.id || doc.activeHistoryState.id!==initial.historyID ||
        doc.width!==initial.documentWidth || doc.height!==initial.documentHeight ||
        Object.keys(initial.area.bounds).some(key=>area.bounds[key]!==initial.area.bounds[key]))
      throw new Error("读取选区期间原文档或选区发生变化，请重新使用选区参考。");
    const modalImage = await captureComposite(doc,area,trackEdges);
    if (modalImage) {
      snapshot = { ...area, documentID:doc.id, documentWidth:doc.width,
        documentHeight:doc.height, historyID:doc.activeHistoryState.id,
        ...modalImage, captureMode:"modal" };
      return;
    }
    let copy, file;
    try {
      // Photoshop performs the reduction in its own document engine, avoiding a
      // full-resolution RGBA allocation in UXP for very large selections.
      copy = await doc.duplicate("PS编辑助手 · 选区快照", true);
      await context.hostControl.registerAutoCloseDocument(copy.id);
      await copy.selection.deselect();
      await copy.crop(area.bounds);
      const edge = Math.max(area.width, area.height);
      if (edge > 3000) {
        const scale = 3000 / edge;
        await copy.resizeImage(Math.max(1, Math.round(area.width * scale)), Math.max(1, Math.round(area.height * scale)), undefined, ps.constants.ResampleMethod.BICUBICSHARPER);
      }
      await copy.flatten();
      const folder = await storage.localFileSystem.getTemporaryFolder();
      file = await folder.createFile("selection-" + Date.now() + ".jpg", { overwrite: true });
      await copy.saveAs.jpg(file, { quality: 12, embedColorProfile: true }, true);
      const bytes = new Uint8Array(await file.read({ format: storage.formats.binary }));
      if (bytes.length > 30 * 1024 * 1024) throw new Error("选区快照超过接口 30MB 上限，请缩小选区。");
      const { encode } = require("./core.js");
      snapshot = { ...area, documentID: doc.id, documentWidth: doc.width, documentHeight: doc.height,
        historyID: doc.activeHistoryState.id, image: "data:image/jpeg;base64," + encode(bytes), captureMode:"compatibility" };
    } finally {
      if (copy) copy.closeWithoutSaving();
      ps.app.activeDocument = doc;
      if (file) { try { await file.delete(); } catch (_) {} }
    }
  };
  if(modalContext) await fallback(modalContext);
  else await ps.core.executeAsModal(fallback, { commandName: "读取 PS编辑助手选区" });
  return snapshot;
}
// Photoshop orders siblings from top to bottom. Keep ancestors of the anchor
// so their masks/blends still apply, hiding only preceding siblings at each level.
function layerScope(layers, anchorID) {
  const above=[];
  for(const layer of Array.from(layers || [])) {
    if(layer.id===anchorID)return {anchor:layer,above};
    if(layer.layers) {
      const nested=layerScope(layer.layers,anchorID);
      if(nested)return {anchor:nested.anchor,above:above.concat(nested.above)};
    }
    above.push(layer);
  }
  return null;
}
function allLayers(layers) {
  return Array.from(layers||[]).flatMap(layer=>[layer,...allLayers(layer.layers)]);
}
async function capture(percent, trackEdges=false) {
  const doc=selectionContext(percent).doc;
  const active=Array.from(doc.activeLayers||[]);
  if(active.length>1)throw new Error("请只选择一个图层作为参考和贴回位置。");
  const anchor=active[0];
  const scope=anchor && layerScope(doc.layers,anchor.id);
  const hidden=scope ? scope.above.filter(layer=>layer.visible) : [];
  let snapshot;
  if(!hidden.length) snapshot=await captureFull(percent,null,trackEdges);
  else await ps.core.executeAsModal(async context=>{
    // No duplicate document or tab switching. Roll back visibility even when
    // capture fails; the original history and visibility are left untouched.
    const suspension=await context.hostControl.suspendHistory({documentID:doc.id,name:"读取所选图层及下方参考"});
    try {
      const replies=await ps.action.batchPlay(hidden.map(layer=>({_obj:"hide",null:[{_ref:"layer",_id:layer.id}],_options:{dialogOptions:"dontDisplay"}})),{immediateRedraw:false});
      if(replies.some(reply=>reply._obj==="error"))throw new Error("无法排除上方图层，请重新选择图层。");
      snapshot=await captureFull(percent,context,trackEdges);
    } finally {
      await context.hostControl.resumeHistory(suspension,false);
    }
    if(snapshot)snapshot.historyID=doc.activeHistoryState.id;
  },{commandName:"读取所选图层及下方参考"});
  if(anchor) {
    if(!doc.activeLayers || doc.activeLayers.length!==1 || doc.activeLayers[0].id!==anchor.id)
      throw new Error("读取期间所选图层发生变化，请重新使用选区参考。");
    snapshot.anchorLayerID=anchor.id;
  }
  return snapshot;
}
async function placedFrame(doc, layer) {
  try {
    const reply = await ps.action.batchPlay([{
      _obj:"get", _target:[
        {_property:"smartObjectMore"}, {_ref:"layer",_id:layer.id}, {_ref:"document",_id:doc.id}
      ], _options:{dialogOptions:"dontDisplay"}
    }],{});
    return logic.smartFrame(reply[0] && reply[0].smartObjectMore && reply[0].smartObjectMore.transform);
  } catch (_) { return null; }
}
async function embed(doc,file,anchor,plan,originalIDs) {
  if(anchor) {
    const selected=await ps.action.batchPlay([{_obj:"select",_target:[{_ref:"layer",_id:anchor.id}],makeVisible:false,_options:{dialogOptions:"dontDisplay"}}],{});
    if(selected[0] && selected[0]._obj==="error")throw new Error("无法选择原参考图层。");
  }
  const command={
    _obj:"placeEvent",null:{_path:storage.localFileSystem.createSessionToken(file),_kind:"local"},
    linked:false,freeTransformCenterState:{_enum:"quadCenterState",_value:"QCSAverage"},
    _options:{dialogOptions:"dontDisplay"}
  };
  if(plan){
    command.width={_unit:"percentUnit",_value:plan.scaleX};
    command.height={_unit:"percentUnit",_value:plan.scaleY};
    command.offset={_obj:"offset",horizontal:{_unit:"pixelsUnit",_value:plan.dx},vertical:{_unit:"pixelsUnit",_value:plan.dy}};
  }
  const [reply]=await ps.action.batchPlay([command],{});
  if(reply && reply._obj==="error")throw new Error("无法置入智能对象。");
  const layer=doc.activeLayers[0];
  if(!layer || layer.kind!==ps.constants.LayerKind.SMARTOBJECT ||
     (originalIDs && (!Number.isInteger(layer.id)||originalIDs.has(layer.id))))throw new Error("未创建新的智能对象，已撤销。");
  if(anchor && anchor.id!==layer.id)await layer.move(anchor,ps.constants.ElementPlacement.PLACEBEFORE);
  return {layer,placed:await placedFrame(doc,layer)};
}
async function paste(file, snapshot) {
  let stage = "进入 Photoshop 贴回操作";
  let selectionWarning = false;
  let alreadyPlaced = false;
  try {
  await ps.core.executeAsModal(async context => {
    stage = "核对原文档";
    const doc = Array.from(ps.app.documents).find(item => item.id === snapshot.documentID);
    const plan=logic.editPlacePlan(snapshot);
    const existing=doc && (plan || snapshot.pasteToken) ? allLayers(doc.layers) : [];
    if (doc && snapshot.pasteToken && existing.some(layer => String(layer.name || "").includes(snapshot.pasteToken))) {
      stage = "确认已有贴回图层";
      alreadyPlaced = true;
      return;
    }
    logic.verifyTarget(doc, snapshot);
    const originalIDs=plan ? new Set(existing.map(layer=>layer.id)) : null;
    const anchor = snapshot.anchorLayerID ? (layerScope(doc.layers,snapshot.anchorLayerID)||{}).anchor : null;
    if(snapshot.anchorLayerID && !anchor)throw new Error("原参考图层已删除，结果可手动置入。");
    let savedSelection, rectangularSelection, suspension, maskData;
    const previousDocument = ps.app.activeDocument;
    try {
      stage = "保存原选区";
      ps.app.activeDocument = doc;
      if (doc.selection.bounds) {
        const bounds = doc.selection.bounds;
        if (doc.selection.solid && bounds.left >= 0 && bounds.top >= 0 && bounds.right <= doc.width && bounds.bottom <= doc.height)
          rectangularSelection = {left:bounds.left,top:bounds.top,right:bounds.right,bottom:bounds.bottom};
        else savedSelection = await ps.imaging.getSelection({ documentID: doc.id });
      }
      stage = "开始历史记录";
      suspension = await context.hostControl.suspendHistory({ documentID: doc.id, name: "PS编辑助手 · 选区编辑与边缘蒙版" });
      await doc.selection.deselect();
      stage = "置入智能对象";
      let {layer,placed}=await embed(doc,file,anchor,plan,originalIDs);
      if(plan && placed) {
        const revised=logic.refinePlacePlan(plan,placed);
        if(revised) {
          // Only this operation's newly embedded, unmasked layer is discarded.
          // Both placements are inside the same rollback-protected history step.
          await layer.delete();
          ({layer,placed}=await embed(doc,file,anchor,revised,originalIDs));
        }
      }
      stage = "定位智能对象";
      layer.name = "PS编辑助手 · 智能对象 · 过渡 " + snapshot.percent + "%";
      const b = layer.boundsNoEffects;
      if (!(b.right > b.left && b.bottom > b.top)) throw new Error("智能对象边界无效。");
      const aligned=plan && placed && !logic.refinePlacePlan(plan,placed);
      if (placed && !aligned) {
        // The transform corners describe the entire embedded canvas, including
        // transparent margins; layer.boundsNoEffects describes visible pixels.
        const target = logic.framePlacement(placed,plan?{...snapshot,correction:null}:snapshot);
        await layer.scale(target.scaleX,target.scaleY,ps.constants.AnchorPosition.TOPLEFT);
        const scaled = await placedFrame(doc,layer);
        if (!scaled) throw new Error("缩放后无法读取智能对象画布边界。");
        // Re-read the actual canvas after scaling; an origin-only translation
        // would put the entire rounding error on the right/bottom edge.
        const x=snapshot.editFit?(target.width-scaled.width)/2:0;
        const y=snapshot.editFit?(target.height-scaled.height)/2:0;
        await layer.translate(target.left-scaled.left+x,target.top-scaled.top+y);
      } else if(!placed) {
        // Older hosts may omit smartObjectMore. Keep the existing geometry path
        // so pasteback remains usable, even though it briefly opens the image.
        stage = "读取兼容尺寸";
        const source = await ps.app.open(file);
        let sourceCanvas;
        try {
          await context.hostControl.registerAutoCloseDocument(source.id);
          const sourceLayer = source.layers[0];
          if (!sourceLayer) throw new Error("生成图像没有可见图层。");
          sourceCanvas = {width:source.width,height:source.height,content:sourceLayer.boundsNoEffects};
        } finally { source.closeWithoutSaving(); ps.app.activeDocument=doc; }
        stage = "定位智能对象";
        const target = logic.placement(sourceCanvas,sourceCanvas.content,b,{...snapshot,correction:null});
        await layer.scale(target.scaleX,target.scaleY,ps.constants.AnchorPosition.TOPLEFT);
        const scaled = layer.boundsNoEffects;
        const x=snapshot.editFit?(target.width-(scaled.right-scaled.left))/2:0;
        const y=snapshot.editFit?(target.height-(scaled.bottom-scaled.top))/2:0;
        await layer.translate(target.left-scaled.left+x,target.top-scaled.top+y);
      }
      if (!snapshot.paintStrokes && snapshot.width*snapshot.height <= 16000000) {
        stage = "创建选区蒙版";
        const pixels=logic.mask(snapshot.width,snapshot.height,snapshot.percent);
        maskData = await ps.imaging.createImageDataFromBuffer(pixels, { width: snapshot.width, height: snapshot.height, components: 1, colorSpace: "Grayscale", colorProfile: "Gray Gamma 2.2" });
        stage = "写入选区蒙版";
        await ps.imaging.putLayerMask({ documentID: doc.id, layerID: layer.id, imageData: maskData, replace: true, targetBounds: { left: snapshot.bounds.left, top: snapshot.bounds.top } });
      } else {
        // Painted masks use bounded tiles even for small selections, avoiding a
        // full-canvas allocation in the host's imaging API.
        stage = "创建画笔蒙版";
        const maskReply = await ps.action.batchPlay([{_obj:"make",new:{_class:"channel"},at:{_ref:"channel",_enum:"channel",_value:"mask"},using:{_enum:"userMaskEnabled",_value:"hideAll"},_options:{dialogOptions:"dontDisplay"}}],{});
        if (maskReply[0] && maskReply[0]._obj === "error") throw new Error("Photoshop 无法创建选区蒙版。");
        // Prepare the union and feather once. Each tile samples the same field,
        // including across tile boundaries and through erased portions.
        const paintRows = snapshot.paintStrokes
          ? maskEditor.prepareAlpha(snapshot.width,snapshot.height,snapshot.paintStrokes,snapshot.percent) : null;
        const rowCount = Math.max(1,Math.floor(2000000/snapshot.width));
        for (let y=0; y<snapshot.height; y+=rowCount) {
          const rows = Math.min(rowCount,snapshot.height-y);
          stage = "计算蒙版第 " + (y+1) + "–" + (y+rows) + " 行";
          const pixels=paintRows ? paintRows(y,rows) : logic.maskRows(snapshot.width,snapshot.height,snapshot.percent,y,rows);
          stage = "创建蒙版第 " + (y+1) + "–" + (y+rows) + " 行图像数据";
          maskData = await ps.imaging.createImageDataFromBuffer(pixels,{width:snapshot.width,height:rows,components:1,colorSpace:"Grayscale",colorProfile:"Gray Gamma 2.2"});
          stage = "写入蒙版第 " + (y+1) + "–" + (y+rows) + " 行";
          try { await ps.imaging.putLayerMask({documentID:doc.id,layerID:layer.id,imageData:maskData,replace:false,targetBounds:{left:snapshot.bounds.left,top:snapshot.bounds.top+y}}); }
          finally { try { maskData.dispose(); } catch (_) {} maskData=null; }
        }
      }
      stage = "恢复原选区";
      try {
        if (savedSelection) await ps.imaging.putSelection({ documentID: doc.id, imageData: savedSelection.imageData, replace: true, targetBounds: { left: savedSelection.sourceBounds.left, top: savedSelection.sourceBounds.top } });
        else if (rectangularSelection) await doc.selection.selectRectangle(rectangularSelection,ps.constants.SelectionType.REPLACE,0);
      } catch (_) { selectionWarning = true; }
      stage = "提交历史记录";
      // The marker is written only after the mask is complete. A failed
      // rollback must never make an unfinished layer look safe to retry-skip.
      if (snapshot.pasteToken) layer.name += " · " + snapshot.pasteToken;
      await context.hostControl.resumeHistory(suspension, true);
      suspension = null;
    } catch (error) {
      let detail = hostError(error);
      if (suspension) {
        try { await context.hostControl.resumeHistory(suspension, false); }
        catch (_) { detail += "；撤销历史记录也失败，请检查图层"; }
        suspension = null;
      }
      throw new Error(stage + "失败：" + detail);
    } finally {
      // Cleanup must not turn a committed paste into a false failure and invite
      // a duplicate paste through the retry button.
      if (maskData) { try { maskData.dispose(); } catch (_) {} }
      if (savedSelection) { try { savedSelection.imageData.dispose(); } catch (_) {} }
      if (previousDocument) {
        try { if (Array.from(ps.app.documents).some(item => item.id === previousDocument.id)) ps.app.activeDocument = previousDocument; }
        catch (_) {}
      }
    }
  }, { commandName: "贴回 PS编辑助手选区编辑结果", timeOut: 10 });
  } catch (error) {
    if (error && typeof error.message === "string" && error.message.includes("失败：")) throw error;
    throw new Error(stage + "失败：" + hostError(error));
  }
  return {selectionWarning,alreadyPlaced};
}
function hostError(error) {
  if (error && error.number === 9) return "Photoshop 正在执行其他操作，请稍后重试";
  if (error && typeof error.message === "string" && error.message.trim()) return error.message.trim();
  if (error && typeof error.errorMessage === "string" && error.errorMessage.trim()) return error.errorMessage.trim();
  if (error && error.number !== undefined) return "Photoshop 错误码 " + error.number;
  return "Photoshop 未提供错误详情";
}
module.exports = { capture, paste, layerScope };
