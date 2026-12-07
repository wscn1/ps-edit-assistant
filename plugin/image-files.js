"use strict";
const ps = require("photoshop");
const INPUT_EXTENSIONS = Object.freeze(["png", "jpg", "jpeg", "webp", "bmp", "gif", "tif", "tiff", "heic", "heif"]);
const MAX_INPUT_BYTES = 30 * 1024 * 1024;
function extension(name) { return String(name || "").split(".").pop().toLowerCase(); }
async function readInput(file) {
  const {storage} = require("uxp");
  const ext = extension(file && file.name);
  if (!INPUT_EXTENSIONS.includes(ext)) throw new Error("请选择 PNG、JPG、WebP、BMP、GIF、TIFF 或 HEIC 图片。");
  if (["png", "jpg", "jpeg"].includes(ext)) {
    const metadata = await file.getMetadata();
    if (metadata.size > MAX_INPUT_BYTES) throw new Error(file.name + " 超过 30MB。");
    const bytes = new Uint8Array(await file.read({format:storage.formats.binary}));
    require("./core.js").imageType(bytes);
    return bytes;
  }
  let output;
  await ps.core.executeAsModal(async context => {
    const previous = ps.app.documents.length ? ps.app.activeDocument : null;
    let doc, converted;
    try {
      doc = await ps.app.open(file);
      await context.hostControl.registerAutoCloseDocument(doc.id);
      if (doc.width > 6000 || doc.height > 6000 || doc.width * doc.height > 36000000) throw new Error("图片超过 6000 × 6000 或 3600 万像素，请先缩小后上传。");
      if (doc.mode !== ps.constants.DocumentMode.RGB) await doc.changeMode(ps.constants.ChangeMode.RGB);
      const folder = await storage.localFileSystem.getTemporaryFolder();
      converted = await folder.createFile("import-" + Date.now() + ".png", {overwrite:true});
      await doc.saveAs.png(converted, {}, true);
      const metadata = await converted.getMetadata();
      if (metadata.size > MAX_INPUT_BYTES) throw new Error("转换后的 PNG 超过 30MB，请先缩小图片。");
      output = new Uint8Array(await converted.read({format:storage.formats.binary}));
      require("./core.js").imageType(output);
    } finally {
      if (converted) { try { await converted.delete(); } catch (_) {} }
      if (doc) doc.closeWithoutSaving();
      if (previous && Array.from(ps.app.documents).some(d => d.id === previous.id)) ps.app.activeDocument = previous;
    }
  }, {commandName:"准备 PS编辑助手参考图"});
  return output;
}
// Read a bounded JPEG from a temporary document; never resize the stored original.
async function jpeg(file, maxEdge, maxBytes, checkRatio) {
  let output;
  await ps.core.executeAsModal(async context => {
    const previous = ps.app.documents.length ? ps.app.activeDocument : null;
    let doc;
    try {
      doc = await ps.app.open(file);
      await context.hostControl.registerAutoCloseDocument(doc.id);
      if (checkRatio && (doc.width / doc.height < 1/3 || doc.width / doc.height > 3)) throw new Error("智能超清仅支持 1:3 至 3:1 的宽高比，请调整选区。");
      // Flatten only this temporary document to retain transparent canvas margins on white.
      await doc.flatten();
      let edge = Math.min(maxEdge, Math.max(doc.width,doc.height));
      for (let attempt=0; attempt<8; attempt++) {
        const ratio = edge / Math.max(doc.width,doc.height);
        const pixels = await ps.imaging.getPixels({documentID:doc.id,sourceBounds:{left:0,top:0,right:doc.width,bottom:doc.height},targetSize:{width:Math.max(1,Math.round(doc.width*ratio)),height:Math.max(1,Math.round(doc.height*ratio))},colorSpace:"RGB",colorProfile:"sRGB IEC61966-2.1",componentSize:8,applyAlpha:true});
        try { output = await ps.imaging.encodeImageData({imageData:pixels.imageData,base64:true}); }
        finally { pixels.imageData.dispose(); }
        if (output.length*3/4 <= maxBytes) return;
        edge = Math.floor(edge*0.75);
      }
      throw new Error("无法将超清输入压缩到 4.7MB 内，请缩小选区。");
    } finally {
      if (doc) doc.closeWithoutSaving();
      if (previous && Array.from(ps.app.documents).some(d=>d.id===previous.id)) ps.app.activeDocument=previous;
    }
  },{commandName:"准备 PS编辑助手图像"});
  return output;
}
async function pasteClipboard() {
  const {storage}=require("uxp");
  let file;
  await ps.core.executeAsModal(async context=>{
    const previous=ps.app.documents.length?ps.app.activeDocument:null;
    let doc,stage="创建临时文档";
    try {
      doc=await ps.app.documents.add({width:16,height:16,resolution:72,mode:"RGBColorMode",fill:"transparent",name:"PS编辑助手 · 剪贴板临时图像"});
      await context.hostControl.registerAutoCloseDocument(doc.id);
      stage="粘贴截图";
      await doc.paste();
      // Photoshop may resolve paste without a Layer return value. Reveal All
      // expands the 16px canvas to the full pasted bitmap without resampling.
      stage="展开截图画布";
      await doc.revealAll();
      stage="保存截图";
      const folder=await storage.localFileSystem.getTemporaryFolder();
      file=await folder.createFile("clipboard-"+Date.now()+".png",{overwrite:true});
      await doc.saveAs.png(file,{},true);
    } catch(error) {
      if(file){try{await file.delete();}catch(_){} file=null;}
      const detail=error && (error.message || String(error));
      throw new Error("Photoshop 读取截图失败（"+stage+"）："+(detail && detail!=="undefined"?detail:"剪贴板可能没有可用的图像数据"));
    } finally {
      if(doc)doc.closeWithoutSaving();
      if(previous && Array.from(ps.app.documents).some(d=>d.id===previous.id))ps.app.activeDocument=previous;
    }
  },{commandName:"读取剪贴板参考图"});
  return file;
}
module.exports={INPUT_EXTENSIONS,readInput,jpeg,pasteClipboard};
