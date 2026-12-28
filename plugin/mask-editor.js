"use strict";
const pako = require("./vendor/pako.js");

function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
function point(x, y) { return {x:clamp(Number(x),0,1),y:clamp(Number(y),0,1)}; }

function frame(width,height) {
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1)
    throw new Error("输入图片尺寸无效。");
  const scale=Math.min(1,3000/Math.max(width,height));
  return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
}
function checkSize(width,height) {
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width*height>9000000)
    throw new Error("蒙版尺寸超出范围。");
}
function checkGray(width,height,pixels) {
  checkSize(width,height);
  if(!pixels||pixels.length!==width*height) throw new Error("蒙版像素数量与尺寸不符。");
}

// A round brush swept along a segment is a capsule. Fill its horizontal
// spans directly, including both circular caps, without stamping overlapping
// discs at pointer speed. Preview, saved mask and paste all use this path.
function stampSegment(pixels,width,height,from,to,size,erase=false) {
  checkGray(width,height,pixels);
  if(!from)from=to;
  if(from.y>to.y)[from,to]=[to,from];
  const x0=clamp(from.x,0,1)*(width-1),y0=clamp(from.y,0,1)*(height-1);
  const x1=clamp(to.x,0,1)*(width-1),y1=clamp(to.y,0,1)*(height-1);
  // At least one pixel must survive even at the corner between four pixels.
  const radius=Math.max(Math.SQRT1_2,clamp(size,1,30)*Math.min(width,height)/200);
  const r2=radius*radius,dx=x1-x0,dy=y1-y0;
  const length=Math.hypot(dx,dy);
  const shift=dy ? radius*dx/length : 0;
  const half=dy ? radius*dy/length : 0;
  const slope=dy ? dx/dy : 0;
  const start=Math.max(0,Math.ceil(y0-radius)),end=Math.min(height-1,Math.floor(y1+radius));
  for(let y=start;y<=end;y++) {
    const a=y-y0,b=y-y1;
    let left,right;
    if(!dy) {
      const extent=Math.sqrt(Math.max(0,r2-a*a));
      left=Math.min(x0,x1)-extent;
      right=Math.max(x0,x1)+extent;
    } else {
      left=a<shift ? x0-Math.sqrt(Math.max(0,r2-a*a)) :
        b>shift ? x1-Math.sqrt(Math.max(0,r2-b*b)) : x0-half+(a-shift)*slope;
      right=a< -shift ? x0+Math.sqrt(Math.max(0,r2-a*a)) :
        b> -shift ? x1+Math.sqrt(Math.max(0,r2-b*b)) : x0+half+(a+shift)*slope;
    }
    const offset=y*width;
    pixels.fill(erase===true?255:0,offset+Math.max(0,Math.ceil(left-1e-7)),
      offset+Math.min(width,Math.floor(right+1e-7)+1));
  }
}
function gray(width,height,strokes) {
  checkSize(width,height);
  const pixels=new Uint8Array(width*height).fill(255);
  for(const stroke of strokes) {
    const points=stroke.points||[];
    if(points.length===1)stampSegment(pixels,width,height,null,points[0],stroke.size,stroke.erase);
    for(let i=1;i<points.length;i++)
      stampSegment(pixels,width,height,points[i-1],points[i],stroke.size,stroke.erase);
  }
  return pixels;
}
function raster(width,height,strokes) {
  const pixels=gray(width,height,strokes),rgb=new Uint8Array(pixels.length*3);
  for(let i=0,j=0;i<pixels.length;i++,j+=3)rgb[j]=rgb[j+1]=rgb[j+2]=pixels[i];
  return rgb;
}

// Feather the painted union after erasing. The one-pixel border treats the
// selection boundary as unpainted, so the returned layer never ends abruptly.
// A 3/4 chamfer transform measures distance to the nearest unpainted pixel.
// The second sweep spreads the local thickness back toward the boundary;
// a narrow stroke keeps an opaque core even alongside a much larger brush.
function feather(pixels,width,height,percent) {
  const stride=width+2,count=stride*(height+2);
  const distance=new Uint16Array(count),thickness=new Uint16Array(count);
  const limit=Math.max(3,Math.round(3*Math.min(width,height)*.15));
  for(let y=0;y<height;y++) {
    let i=(y+1)*stride+1;
    for(let x=0;x<width;x++,i++) {
      if(!pixels[y*width+x])continue;
      distance[i]=Math.min(limit,distance[i-1]+3,distance[i-stride]+3,
        distance[i-stride-1]+4,distance[i-stride+1]+4);
    }
  }
  for(let y=height-1;y>=0;y--) {
    let i=(y+1)*stride+width;
    for(let x=width-1;x>=0;x--,i--) {
      if(!distance[i])continue;
      distance[i]=Math.min(distance[i],distance[i+1]+3,distance[i+stride]+3,
        distance[i+stride-1]+4,distance[i+stride+1]+4);
      thickness[i]=Math.max(distance[i],thickness[i+1]-1,thickness[i+stride]-1,
        thickness[i+stride-1]-1,thickness[i+stride+1]-1);
    }
  }
  for(let y=0;y<height;y++) {
    let i=(y+1)*stride+1;
    for(let x=0;x<width;x++,i++) {
      if(!distance[i])continue;
      thickness[i]=Math.max(thickness[i],thickness[i-1]-1,thickness[i-stride]-1,
        thickness[i-stride-1]-1,thickness[i-stride+1]-1);
      // Pixel centres are half a pixel (1.5 units) inside the hard edge.
      const edge=x===0||x===width-1||y===0||y===height-1;
      const d=distance[i]-1.5;
      // The propagated peak loses one unit per step, versus three for
      // distance. Restore that loss when estimating the local brush radius.
      const radius=thickness[i]-1.5+(thickness[i]-distance[i])*.5;
      const ramp=radius*percent/100;
      const t=edge&&thickness[i]>3 ? 0 : Math.min(1,d/ramp);
      pixels[y*width+x]=Math.round(255*t*t*(3-2*t));
    }
  }
}

// Restrict resampling to nonempty spans and reuse column weights for all
// tiles. A small stroke on a large PSD should not rescan every empty pixel.
function scaledRows(alpha,w,h,width,height,softness) {
  const start=new Uint32Array(h),end=new Uint32Array(h);
  for(let y=0;y<h;y++) {
    let left=0,right=w;
    while(left<w&&!alpha[y*w+left])left++;
    while(right>left&&!alpha[y*w+right-1])right--;
    start[y]=Math.floor(left*width/w);
    end[y]=Math.ceil(right*width/w);
  }
  const nearest=new Uint16Array(width),left=new Uint16Array(width),mix=new Float32Array(width);
  for(let col=0;col<width;col++) {
    const source=(col+.5)*w/width;
    nearest[col]=Math.floor(source);
    const x=clamp(source-.5,0,w-1);
    left[col]=Math.floor(x);
    mix[col]=x-left[col];
  }
  return (startY,rows)=>{
    const output=new Uint8Array(width*rows);
    for(let row=0;row<rows;row++) {
      const source=(startY+row+.5)*h/height;
      const sy=Math.floor(source),base=sy*w;
      const y=clamp(source-.5,0,h-1);
      const top=Math.floor(y)*w,bottom=Math.min(top+w,(h-1)*w),fy=y-Math.floor(y);
      for(let col=start[sy];col<end[sy];col++) {
        if(!alpha[base+nearest[col]])continue;
        if(!softness) {output[row*width+col]=255;continue;}
        const l=left[col],r=Math.min(l+1,w-1),fx=mix[col];
        const a=alpha[top+l]*(1-fx)+alpha[top+r]*fx;
        const b=alpha[bottom+l]*(1-fx)+alpha[bottom+r]*fx;
        output[row*width+col]=Math.round(a*(1-fy)+b*fy);
      }
    }
    return output;
  };
}

// Build one mask in the coordinate system of the uploaded PNG. The layer
// mask uses the opposite polarity. Never feather outside the black region.
function prepareAlpha(width,height,strokes,percent) {
  const {width:w,height:h}=frame(width,height);
  const alpha=gray(w,h,strokes);
  for(let i=0;i<alpha.length;i++)alpha[i]=255-alpha[i];
  const softness=clamp(Number(percent),0,70);
  if(softness)feather(alpha,w,h,softness);
  const sample=w===width&&h===height ?
    (startY,rows)=>alpha.slice(startY*w,(startY+rows)*w) :
    scaledRows(alpha,w,h,width,height,softness);
  return (startY,rows)=>{
    if(!Number.isInteger(startY)||!Number.isInteger(rows)||startY<0||rows<1||startY+rows>height)
      throw new Error("蒙版范围无效。");
    return sample(startY,rows);
  };
}
function alphaRows(width,height,strokes,percent,startY,rows) {
  return prepareAlpha(width,height,strokes,percent)(startY,rows);
}
function dimensions(bytes) {
  if(bytes.length>=24 && [137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)) {
    return {width:read32(bytes,16),height:read32(bytes,20)};
  }
  if(bytes.length>=4 && bytes[0]===255 && bytes[1]===216) {
    for(let offset=2;offset+4<bytes.length;) {
      if(bytes[offset++]!==255)throw new Error("JPEG 图像结构无效。");
      while(bytes[offset]===255)offset++;
      const marker=bytes[offset++];
      if(marker===0xD9||marker===0xDA)break;
      if(marker===0x01||(marker>=0xD0&&marker<=0xD7))continue;
      if(offset+2>bytes.length)break;
      const length=(bytes[offset]<<8)|bytes[offset+1];
      if(length<2||offset+length>bytes.length)break;
      if([0xC0,0xC1,0xC2,0xC3,0xC5,0xC6,0xC7,0xC9,0xCA,0xCB,0xCD,0xCE,0xCF].includes(marker)&&length>=7)
        return {width:(bytes[offset+5]<<8)|bytes[offset+6],height:(bytes[offset+3]<<8)|bytes[offset+4]};
      offset+=length;
    }
  }
  throw new Error("无法读取输入图片尺寸，请重新选择图片。");
}
function read32(bytes,offset) { return ((bytes[offset]*0x1000000)+(bytes[offset+1]<<16)+(bytes[offset+2]<<8)+bytes[offset+3])>>>0; }
function write32(bytes,offset,value) { bytes[offset]=(value>>>24)&255;bytes[offset+1]=(value>>>16)&255;bytes[offset+2]=(value>>>8)&255;bytes[offset+3]=value&255; }
function crc32(bytes,start,end) {
  let crc=-1;
  for(let i=start;i<end;i++){crc^=bytes[i];for(let bit=0;bit<8;bit++)crc=(crc>>>1)^((crc&1)?0xEDB88320:0);}
  return (crc^-1)>>>0;
}
function chunk(type,data) {
  const output=new Uint8Array(data.length+12);
  write32(output,0,data.length);
  for(let i=0;i<4;i++)output[4+i]=type.charCodeAt(i);
  output.set(data,8);
  write32(output,output.length-4,crc32(output,4,output.length-4));
  return output;
}
function png(width,height,raw,overlay) {
  const header=new Uint8Array(13);
  write32(header,0,width);write32(header,4,height);
  header[8]=overlay?1:8;
  header[9]=overlay?3:0;
  const pieces=[new Uint8Array([137,80,78,71,13,10,26,10]),chunk("IHDR",header)];
  if(overlay) {
    const [r,g,b,a]=overlay;
    pieces.push(chunk("PLTE",new Uint8Array([r,g,b,r,g,b])),chunk("tRNS",new Uint8Array([0,a])));
  }
  pieces.push(chunk("IDAT",pako.deflate(raw,{level:1})),chunk("IEND",new Uint8Array(0)));
  const size=pieces.reduce((sum,piece)=>sum+piece.length,0),output=new Uint8Array(size);
  let offset=0;
  for(const piece of pieces){output.set(piece,offset);offset+=piece.length;}
  return output;
}
function encodeGray(width,height,pixels) {
  checkGray(width,height,pixels);
  const raw=new Uint8Array((width+1)*height);
  for(let y=0;y<height;y++)raw.set(pixels.subarray(y*width,(y+1)*width),y*(width+1)+1);
  return png(width,height,raw);
}
function encodeOverlay(width,height,pixels,color) {
  checkGray(width,height,pixels);
  const stride=Math.ceil(width/8)+1,raw=new Uint8Array(stride*height);
  for(let y=0;y<height;y++) {
    const offset=y*stride+1;
    for(let x=0;x<width;x++)if(pixels[y*width+x]<128)raw[offset+(x>>3)]|=128>>(x&7);
  }
  return png(width,height,raw,color);
}
function encode(sourceBytes,strokes) {
  const source=dimensions(sourceBytes);
  const {width,height}=frame(source.width,source.height);
  return encodeGray(width,height,gray(width,height,strokes));
}
module.exports={point,raster,alphaRows,dimensions,encode,gray,stampSegment,prepareAlpha,frame,encodeGray,encodeOverlay};
