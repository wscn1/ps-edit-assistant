"use strict";
function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
function point(x, y) { return {x:clamp(Number(x),0,1),y:clamp(Number(y),0,1)}; }
function paint(width, height, strokes, components) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > 9000000) throw new Error("蒙版尺寸超出范围。");
  const pixels = new Uint8Array(width * height * components);
  pixels.fill(255);
  const short = Math.min(width,height);
  for (const stroke of strokes) {
    const radius = clamp(Number(stroke.size),1,30) / 200 * short;
    const points = stroke.points || [];
    const stamp = (cx,cy) => {
      const left=Math.max(0,Math.floor(cx-radius)),right=Math.min(width-1,Math.ceil(cx+radius));
      const top=Math.max(0,Math.floor(cy-radius)),bottom=Math.min(height-1,Math.ceil(cy+radius));
      const r2=radius*radius;
      for(let y=top;y<=bottom;y++) for(let x=left;x<=right;x++) {
        if((x-cx)*(x-cx)+(y-cy)*(y-cy)>r2)continue;
        const offset=(y*width+x)*components;
        for(let channel=0;channel<components;channel++)pixels[offset+channel]=0;
      }
    };
    let previous=null;
    for(const raw of points) {
      const current=point(raw.x,raw.y);
      const x=current.x*(width-1),y=current.y*(height-1);
      if(previous) {
        const dx=x-previous.x,dy=y-previous.y;
        const steps=Math.max(1,Math.ceil(Math.hypot(dx,dy)/Math.max(1,radius/2)));
        for(let i=1;i<=steps;i++) stamp(previous.x+dx*i/steps,previous.y+dy*i/steps);
      } else stamp(x,y);
      previous={x,y};
    }
  }
  return pixels;
}
function raster(width,height,strokes) { return paint(width,height,strokes,3); }
function alphaRows(width,height,strokes,percent,startY,rows) {
  if(!Number.isInteger(width)||!Number.isInteger(height)||!Number.isInteger(startY)||!Number.isInteger(rows)||width<1||height<1||startY<0||rows<1||startY+rows>height)throw new Error("蒙版范围无效。");
  const output=new Uint8Array(width*rows);
  const short=Math.min(width,height);
  for(const stroke of strokes) {
    const radius=clamp(Number(stroke.size),1,30)/200*short;
    const softness=radius*clamp(Number(percent),0,70)/100;
    const points=stroke.points||[];
    const stamp=(cx,cy)=>{
      const left=Math.max(0,Math.floor(cx-radius)),right=Math.min(width-1,Math.ceil(cx+radius));
      const top=Math.max(startY,Math.floor(cy-radius)),bottom=Math.min(startY+rows-1,Math.ceil(cy+radius));
      for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
        const distance=Math.hypot(x-cx,y-cy);
        if(distance>radius)continue;
        const t=softness?clamp((radius-distance)/softness,0,1):1;
        const smooth=t*t*(3-2*t);
        const index=(y-startY)*width+x;
        output[index]=Math.max(output[index],Math.round(smooth*255));
      }
    };
    let previous=null;
    for(const raw of points){
      const current=point(raw.x,raw.y),x=current.x*(width-1),y=current.y*(height-1);
      if(previous){
        const dx=x-previous.x,dy=y-previous.y;
        const steps=Math.max(1,Math.ceil(Math.hypot(dx,dy)/Math.max(1,radius/2)));
        for(let i=1;i<=steps;i++)stamp(previous.x+dx*i/steps,previous.y+dy*i/steps);
      }else stamp(x,y);
      previous={x,y};
    }
  }
  return output;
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
function deflateStored(raw) {
  const blocks=Math.ceil(raw.length/65535);
  const output=new Uint8Array(2+raw.length+blocks*5+4);
  output[0]=0x78;output[1]=0x01;
  let source=0,target=2,a=1,b=0;
  while(source<raw.length) {
    const count=Math.min(65535,raw.length-source);
    output[target++]=source+count===raw.length?1:0;
    output[target++]=count&255;output[target++]=count>>>8;
    output[target++]=(~count)&255;output[target++]=((~count)>>>8)&255;
    output.set(raw.subarray(source,source+count),target);
    for(let i=source;i<source+count;i++){a=(a+raw[i])%65521;b=(b+a)%65521;}
    source+=count;target+=count;
  }
  write32(output,target,((b<<16)|a)>>>0);
  return output;
}
function encode(sourceBytes,strokes) {
  const source=dimensions(sourceBytes);
  if(!source.width||!source.height)throw new Error("输入图片尺寸无效。");
  const scale=Math.min(1,3000/Math.max(source.width,source.height));
  const width=Math.max(1,Math.round(source.width*scale)),height=Math.max(1,Math.round(source.height*scale));
  const gray=paint(width,height,strokes,1);
  const raw=new Uint8Array((width+1)*height);
  for(let y=0;y<height;y++)raw.set(gray.subarray(y*width,(y+1)*width),y*(width+1)+1);
  const header=new Uint8Array(13);
  write32(header,0,width);write32(header,4,height);
  header[8]=8;header[9]=0;
  const pieces=[new Uint8Array([137,80,78,71,13,10,26,10]),chunk("IHDR",header),chunk("IDAT",deflateStored(raw)),chunk("IEND",new Uint8Array(0))];
  const size=pieces.reduce((sum,piece)=>sum+piece.length,0),output=new Uint8Array(size);
  let offset=0;for(const piece of pieces){output.set(piece,offset);offset+=piece.length;}
  return output;
}
module.exports={point,raster,alphaRows,dimensions,encode};
