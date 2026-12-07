"use strict";
const ps = require("photoshop");
const { storage } = require("uxp");
const logic = require("./edit-core.js");
async function capture(percent) {
  let snapshot;
  await ps.core.executeAsModal(async context => {
    if (!ps.app.documents.length) throw new Error("请先打开需要编辑的图像。");
    const doc = ps.app.activeDocument;
    if (!doc.selection.bounds || !doc.selection.solid) throw new Error("请使用矩形选框工具（羽化设为 0）框选；边缘渐变由插件蒙版生成。");
    if (doc.mode !== ps.constants.DocumentMode.RGB) throw new Error("选区编辑目前支持 RGB 文档，请先转换文档模式。");
    const area = logic.geometry(doc.selection.bounds, doc.width, doc.height, percent);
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
      snapshot = { ...area, documentID: doc.id, documentWidth: doc.width, documentHeight: doc.height, historyID: doc.activeHistoryState.id, image: "data:image/jpeg;base64," + encode(bytes) };
    } finally {
      if (copy) copy.closeWithoutSaving();
      ps.app.activeDocument = doc;
      if (file) { try { await file.delete(); } catch (_) {} }
    }
  }, { commandName: "读取 PS编辑助手选区" });
  return snapshot;
}
async function paste(file, snapshot) {
  await ps.core.executeAsModal(async context => {
    const doc = Array.from(ps.app.documents).find(item => item.id === snapshot.documentID);
    logic.verifyTarget(doc, snapshot);
    let savedSelection, rectangularSelection, suspension, maskData;
    const previousDocument = ps.app.activeDocument;
    try {
      const source = await ps.app.open(file);
      let sourceCanvas;
      try {
        await context.hostControl.registerAutoCloseDocument(source.id);
        const layer = source.layers[0];
        if (!layer) throw new Error("生成图像没有可见图层。");
        sourceCanvas = {width:source.width,height:source.height,content:layer.boundsNoEffects};
      } finally { source.closeWithoutSaving(); }
      ps.app.activeDocument = doc;
      if (doc.selection.bounds) {
        const bounds = doc.selection.bounds;
        if (doc.selection.solid && bounds.left >= 0 && bounds.top >= 0 && bounds.right <= doc.width && bounds.bottom <= doc.height) rectangularSelection = {...bounds};
        else savedSelection = await ps.imaging.getSelection({ documentID: doc.id });
      }
      suspension = await context.hostControl.suspendHistory({ documentID: doc.id, name: "PS编辑助手 · 选区编辑与边缘蒙版" });
      await doc.selection.deselect();
      const replies = await ps.action.batchPlay([{
        _obj: "placeEvent", null: { _path: storage.localFileSystem.createSessionToken(file), _kind: "local" },
        linked: false, freeTransformCenterState: { _enum: "quadCenterState", _value: "QCSAverage" },
        _options: { dialogOptions: "dontDisplay" }
      }], {});
      if (replies[0] && replies[0]._obj === "error") throw new Error("无法置入智能对象。");
      const layer = doc.activeLayers[0];
      if (!layer || layer.kind !== ps.constants.LayerKind.SMARTOBJECT) throw new Error("置入结果不是智能对象，已撤销。");
      layer.name = "PS编辑助手 · 智能对象 · 过渡 " + snapshot.percent + "%";
      if (doc.layers[0].id !== layer.id) await layer.move(doc.layers[0], ps.constants.ElementPlacement.PLACEBEFORE);
      const b = layer.boundsNoEffects;
      if (!(b.right > b.left && b.bottom > b.top)) throw new Error("智能对象边界无效。");
      const target = logic.placement(sourceCanvas,sourceCanvas.content,b,snapshot);
      await layer.scale(target.scaleX,target.scaleY,ps.constants.AnchorPosition.TOPLEFT);
      const scaled = layer.boundsNoEffects;
      await layer.translate(target.left - scaled.left, target.top - scaled.top);
      if (snapshot.width*snapshot.height <= 16000000) {
        maskData = await ps.imaging.createImageDataFromBuffer(logic.mask(snapshot.width, snapshot.height, snapshot.percent), { width: snapshot.width, height: snapshot.height, components: 1, colorSpace: "Grayscale", colorProfile: "Gray Gamma 2.2" });
        await ps.imaging.putLayerMask({ documentID: doc.id, layerID: layer.id, imageData: maskData, replace: true, targetBounds: { left: snapshot.bounds.left, top: snapshot.bounds.top } });
      } else {
        // Start with a black mask, then write the same smoothstep ramp in bounded rows.
        const maskReply = await ps.action.batchPlay([{_obj:"make",new:{_class:"channel"},at:{_ref:"channel",_enum:"channel",_value:"mask"},using:{_enum:"userMaskEnabled",_value:"hideAll"},_options:{dialogOptions:"dontDisplay"}}],{});
        if (maskReply[0] && maskReply[0]._obj === "error") throw new Error("Photoshop 无法创建选区蒙版。");
        const rowCount = Math.max(1,Math.floor(2000000/snapshot.width));
        for (let y=0; y<snapshot.height; y+=rowCount) {
          const rows = Math.min(rowCount,snapshot.height-y);
          maskData = await ps.imaging.createImageDataFromBuffer(logic.maskRows(snapshot.width,snapshot.height,snapshot.percent,y,rows),{width:snapshot.width,height:rows,components:1,colorSpace:"Grayscale",colorProfile:"Gray Gamma 2.2"});
          try { await ps.imaging.putLayerMask({documentID:doc.id,layerID:layer.id,imageData:maskData,replace:false,targetBounds:{left:snapshot.bounds.left,top:snapshot.bounds.top+y}}); }
          finally { maskData.dispose(); maskData=null; }
        }
      }
      if (savedSelection) await ps.imaging.putSelection({ documentID: doc.id, imageData: savedSelection.imageData, replace: true, targetBounds: { left: savedSelection.sourceBounds.left, top: savedSelection.sourceBounds.top } });
      else if (rectangularSelection) await doc.selection.selectRectangle(rectangularSelection,ps.constants.SelectionType.REPLACE,0);
      await context.hostControl.resumeHistory(suspension, true);
      suspension = null;
    } catch (error) {
      if (suspension) { await context.hostControl.resumeHistory(suspension, false); suspension = null; }
      throw error;
    } finally {
      if (maskData) maskData.dispose();
      if (savedSelection) savedSelection.imageData.dispose();
      if (previousDocument && Array.from(ps.app.documents).some(item => item.id === previousDocument.id)) ps.app.activeDocument = previousDocument;
    }
  }, { commandName: "贴回 PS编辑助手选区编辑结果" });
}
module.exports = { capture, paste };
