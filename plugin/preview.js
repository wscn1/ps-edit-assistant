"use strict";
// Inspect full-size decoded pixels before creating the preview. The saved and
// embedded original is never re-encoded. Optional analysis cannot block it.
const {dimensions} = require("./mask-editor.js");
const UPNG = require("./vendor/upng.js");
function thumbnail(bytes, edge = 640, inspect = null) {
  const size = dimensions(bytes);
  if (size.width * size.height > 72000000) throw new Error("图片过大，已保留原图，跳过预览。");
  let image;
  if (bytes[0] === 255) {
    image = require("./vendor/jpeg-decoder.js")(bytes,{useTArray:true,previewMaxEdge:edge,maxResolutionInMP:72,maxMemoryUsageInMB:384});
  } else {
    const decoded = UPNG.decode(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
    if(decoded.tabs.acTL)throw new Error("动态图片不生成预览。");
    image={width:decoded.width,height:decoded.height,data:new Uint8Array(UPNG.toRGBA8(decoded)[0])};
  }
  if (inspect && image.width===size.width && image.height===size.height) {
    try { inspect(image); } catch (_) { /* Fall back to geometric placement. */ }
  }
  const scale = Math.min(1,edge/Math.max(image.width,image.height));
  const width=Math.max(1,Math.round(image.width*scale)), height=Math.max(1,Math.round(image.height*scale));
  const rgba=new Uint8Array(width*height*4);
  // Small box sampling prevents thin lines disappearing at panel scale.
  for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
    let r=0,g=0,b=0,a=0;
    for(let sy=0;sy<2;sy++)for(let sx=0;sx<2;sx++) {
      const ix=Math.min(image.width-1,Math.floor((x+(sx+.5)/2)*image.width/width));
      const iy=Math.min(image.height-1,Math.floor((y+(sy+.5)/2)*image.height/height));
      const i=(iy*image.width+ix)*4, alpha=image.data[i+3];
      r+=image.data[i]*alpha;g+=image.data[i+1]*alpha;b+=image.data[i+2]*alpha;a+=alpha;
    }
    const i=(y*width+x)*4;
    if(a){rgba[i]=Math.round(r/a);rgba[i+1]=Math.round(g/a);rgba[i+2]=Math.round(b/a);}
    rgba[i+3]=Math.round(a/4);
  }
  return {bytes:new Uint8Array(UPNG.encode([rgba.buffer],width,height,0)),width,height};
}
module.exports={thumbnail};
