"use strict";
const ps = require("photoshop");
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
    let doc;
    try {
      doc=await ps.app.documents.add({width:16,height:16,resolution:72,mode:"RGBColorMode",fill:"transparent",name:"PS编辑助手 · 剪贴板临时图像"});
      await context.hostControl.registerAutoCloseDocument(doc.id);
      const layer=await doc.paste();
      if(!layer)throw new Error("剪贴板中没有可粘贴图片，请使用复制图片或截图。");
      await doc.revealAll();
      await doc.crop(layer.boundsNoEffects);
      const folder=await storage.localFileSystem.getTemporaryFolder();
      file=await folder.createFile("clipboard-"+Date.now()+".png",{overwrite:true});
      await doc.saveAs.png(file,{},true);
    } catch(error) {
      if(file){try{await file.delete();}catch(_){} file=null;}
      throw new Error("无法粘贴剪贴板图片，请复制图片内容或使用上传图片。" );
    } finally {
      if(doc)doc.closeWithoutSaving();
      if(previous && Array.from(ps.app.documents).some(d=>d.id===previous.id))ps.app.activeDocument=previous;
    }
  },{commandName:"读取剪贴板参考图"});
  return file;
}
module.exports={jpeg,pasteClipboard};
