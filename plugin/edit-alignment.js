"use strict";
// Integer pixel centres here are indices, not Photoshop corner positions.
const HALF=8, SEARCH=2, SIDE=2*HALF+1, WIDE=SIDE+2*SEARCH;
const {nearFrame} = require("./edit-core.js");

function luma(d,i){return (d[i]+2*d[i+1]+d[i+2])/4;}
function sample(img,x,y) {
  const col=Math.floor(x),row=Math.floor(y),c=img.components,d=img.data;
  const i=c*(row*img.width+col),j=i+img.width*c;
  const u=x-col,v=y-row;
  return (1-v)*((1-u)*luma(d,i)+u*luma(d,i+c))+v*((1-u)*luma(d,j)+u*luma(d,j+c));
}
function patch(img,x,y,dx,dy,radius) {
  if(x-dx*(radius+.25)<1 || y-dy*(radius+.25)<1 || x+dx*(radius+.25)>img.width-1 || y+dy*(radius+.25)>img.height-1)return null;
  const a=new Float32Array((radius*2+1)**2);
  let i=0;
  for(let v=-radius;v<=radius;v++)for(let u=-radius;u<=radius;u++){
    const px=x-.5+u*dx,py=y-.5+v*dy;
    const val=(sample(img,px-dx*.25,py-dy*.25)+sample(img,px+dx*.25,py-dy*.25)+
               sample(img,px-dx*.25,py+dy*.25)+sample(img,px+dx*.25,py+dy*.25))/4;
    if(!Number.isFinite(val))return null;
    a[i++]=val;
  }
  return a;
}
// Normalised correlation ignores changes in brightness and contrast.
function motion({values:a,power:aa},b){
  const n=SIDE*SIDE;
  const size=2*SEARCH+1, score=new Float32Array(size*size);
  let best=-1,bx=0,by=0;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    let ab=0,bb=0,sum=0,k=0;
    for(let j=0;j<SIDE;j++){
      let r=(j+y)*WIDE+x;
      for(let i=0;i<SIDE;i++){
        const v=b[r++];ab+=v*a[k++];sum+=v;bb+=v*v;
      }
    }
    const variance=bb-sum*sum/n;
    const c=variance>n*9 ? ab/Math.sqrt(aa*variance) : -1;
    score[y*size+x]=c;
    if(c>best){best=c;bx=x;by=y;}
  }
  if(best<.87 || bx<1 || by<1 || bx>=size-1 || by>=size-1)return null;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    if((Math.abs(x-bx)>1||Math.abs(y-by)>1)&&score[y*size+x]>best-.035)return null;
  }
  // Fit a quadratic around the strongest interior peak to recover subpixels.
  const k=by*size+bx,xx=2*best-score[k-1]-score[k+1],yy=2*best-score[k-size]-score[k+size],
    xy=(score[k-size+1]+score[k+size-1]-score[k-size-1]-score[k+size+1])/4;
  const x=(score[k+1]-score[k-1])/2,y=(score[k+size]-score[k-size])/2,det=xx*yy-xy*xy;
  if(det<.03*(xx+yy)**2 || det<1e-5)return null;
  const dx=(x*yy-y*xy)/det,dy=(y*xx-x*xy)/det;
  if(Math.abs(dx)>.8||Math.abs(dy)>.8)return null;
  return {dx:bx-SEARCH+dx,dy:by-SEARCH+dy};
}
function fit(points){
  // Least-squares model: (dx,dy) = t + z*(x,y) relative to the centre.
  let sx=0,sy=0,sdx=0,sdy=0,xx=0,xd=0;
  for(const {x,y,dx,dy} of points){
    sx+=x;sy+=y;sdx+=dx;sdy+=dy;
    xx+=x*x+y*y;xd+=x*dx+y*dy;
  }
  const n=points.length;
  const z=(xd-(sx*sdx+sy*sdy)/n)/(xx-(sx*sx+sy*sy)/n);
  return {z,x:(sdx-z*sx)/n,y:(sdy-z*sy)/n};
}
function error(p,m){
  return Math.hypot(p.dx-m.x-m.z*p.x,p.dy-m.y-m.z*p.y);
}

// Retain at most 64 small patches (~73 KiB), never the whole document.
// Use a shared sampling grid in edge coordinates, independent of preview size.
function prepare({width,height,components,data}){
  if(![3,4].includes(components) || data.length!==width*height*components)return null;
  const step=Math.max(1,width/1100,height/1100),w=width/step,h=height/step;
  if(w<180||h<180)return null;
  const patches=[],image={width,height,components,data};
  for(let j=0;j<10;j++)for(let i=0;i<10;i++){
    // The subject in the middle is expected to change.
    if(j>=2&&j<8&&i>=2&&i<8)continue;
    const u=(i+.5)/10,v=(j+.5)/10;
    const values=patch(image,u*width,v*height,step,step,HALF);
    if(!values)continue;
    let mean=0,power=0;
    for(let k=0;k<values.length;k++)mean+=values[k];
    mean/=values.length;
    for(let k=0;k<values.length;k++){values[k]-=mean;power+=values[k]*values[k];}
    if(power>=values.length*16)patches.push({u,v,values,power});
  }
  return patches.length>=12 ? {w,h,patches} : null;
}

// Permit only a tiny uniform zoom and translation supported by all four sides.
// Repainting, flat/ambiguous borders or incompatible aspect ratios abstain.
function estimate(reference,result,frame){
  if(!reference || !frame.percent || !nearFrame(result,frame))return null;
  const {w,h,patches}=reference,{width,height,data}=result;
  if(width<w*.9 || height<h*.9 || data.length!==width*height*4)return null;
  for(let i=3;i<data.length;i+=4)if(data[i]!==255)return null;
  const image={width,height,data,components:4},pts=[];
  for(const p of patches){
    const {u,v}=p;
    const q=patch(image,u*width,v*height,width/w,height/h,HALF+SEARCH);
    const d=q&&motion(p,q);
    if(d)pts.push({x:(u-.5)*w,y:(v-.5)*h,...d});
  }
  if(pts.length<12)return null;
  let matches=pts;
  for(const tol of [.55,.35]){
    const model=fit(matches);
    matches=pts.filter(p=>error(p,model)<tol);
    if(matches.length<12||matches.length<pts.length*.68)return null;
  }
  const m=fit(matches);
  const coverage = [0,0,0,0], scores=[];
  for(const p of matches){
    if(p.x<-.3*w)coverage[0]++;
    if(p.x>.3*w)coverage[1]++;
    if(p.y<-.3*h)coverage[2]++;
    if(p.y>.3*h)coverage[3]++;
    scores.push(Math.hypot(p.dx,p.dy)-error(p,m));
  }
  const gain=scores.sort((u,v)=>u-v)[Math.floor(scores.length/2)];
  if(Math.min(...coverage)<2 || gain<.12 || Math.abs(m.z)>.0025)return null;
  // Invert the measured displacement; leave the mask in selection coordinates.
  const scale=1/(1+m.z),dx=-m.x*scale*frame.width/w,dy=-m.y*scale*frame.height/h;
  if(Math.max(Math.abs(dx)+Math.abs(scale-1)*frame.width/2,Math.abs(dy)+Math.abs(scale-1)*frame.height/2)>2)return null;
  return {scale,dx,dy,sourceWidth:width,sourceHeight:height};
}
module.exports={prepare,estimate};
