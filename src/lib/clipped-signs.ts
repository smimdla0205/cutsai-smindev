type Raster = Uint8Array | Uint8ClampedArray;
type Box = { x: number; y: number; width: number; height: number };
type Stroke = Box & { pixels: Int32Array };
type Word = { box: Box; parts: Stroke[]; left: number; right: number; top: number; bottom: number };

// 굵은 흰 글씨는 축소된 장면에서 획 가운데의 국소 대비가 사라진다.
// 밝은 획을 원래 크기로 묶고, 실제 컷 경계에 걸친 묶음만 확대 판독에 보낸다.
export function clippedSignWords(data: Raster, width: number, height: number, channels: 3 | 4, imageWidth=750): Word[] {
  const area = width * height;
  const scale=Math.max(.45,Math.min(2,imageWidth/750));
  const bright = new Uint8Array(area);
  for (let i=0; i<area; i++) {
    const p = i*channels;
    bright[i] = Number(Math.min(data[p], data[p+1], data[p+2]) >= 216);
  }
  const queue = new Int32Array(area);
  const strokes: Stroke[] = [];
  for (let seed=0; seed<area; seed++) {
    if (!bright[seed]) continue;
    queue[0]=seed; bright[seed]=0;
    let count=1, x0=width, x1=0, y0=height, y1=0;
    for (let j=0; j<count; j++) {
      const n=queue[j], x=n%width, y=Math.floor(n/width);
      x0=Math.min(x0,x); x1=Math.max(x1,x); y0=Math.min(y0,y); y1=Math.max(y1,y);
      for (let row=Math.max(0,y-1); row<=Math.min(height-1,y+1); row++) {
        for (let col=Math.max(0,x-1); col<=Math.min(width-1,x+1); col++) {
          const k=row*width+col;
          if (bright[k]) { bright[k]=0; queue[count++]=k; }
        }
      }
    }
    const w=x1-x0+1, h=y1-y0+1;
    if (count<180*scale**2 || Math.min(w,h)<10*scale || Math.max(w,h)>200*scale || count<w*h*.12 || count>w*h*.83) continue;
    strokes.push({x:x0,y:y0,width:w,height:h,pixels:queue.slice(0,count)});
    if (strokes.length>1200) return [];
  }
  // 실제 검은 테두리와 바로 바깥의 흰 여백이 나란해야 한다.
  function frame(edge:number, direction:number, from:number, to:number, vertical:boolean) {
    const extent = vertical ? width : height;
    for (let step=0; step<=Math.ceil(7*scale); step++) {
      const at=edge+direction*step;
      if (at<0 || at>=extent) return null;
      const outside=at+direction*Math.max(2,Math.round(3*scale));
      if (outside<0 || outside>=extent) continue;
      let line=0, paper=0, n=0;
      for (let t=from; t<=to; t+=2) {
        const p=(vertical ? t*width+at : at*width+t)*channels;
        const q=(vertical ? t*width+outside : outside*width+t)*channels;
        if (Math.max(data[p], data[p+1], data[p+2])<115) line++;
        if (Math.min(data[q], data[q+1], data[q+2])>225) paper++;
        n++;
      }
      if(line/n>.93 && paper/n>.90) return edge;
    }
    return null;
  }
  const remaining=new Set(strokes), result:Word[]=[];
  for (const first of remaining) {
    const group=new Set([first]); remaining.delete(first);
    for (const a of group) for (const b of remaining) {
      const s=Math.max(a.width,a.height), t=Math.max(b.width,b.height);
      const dx=Math.max(0,a.x-b.x-b.width,b.x-a.x-a.width);
      const dy=Math.max(0,a.y-b.y-b.height,b.y-a.y-a.height);
      if(Math.min(s,t)<Math.max(s,t)*.43 || Math.hypot(dx,dy)>.38*Math.max(s,t)) continue;
      remaining.delete(b); group.add(b);
    }
    const parts=[...group];
    if(parts.length<3 || parts.length>24) continue;
    const x=Math.min(...parts.map(p=>p.x)), y=Math.min(...parts.map(p=>p.y));
    const right=Math.max(...parts.map(p=>p.x+p.width-1)), bottom=Math.max(...parts.map(p=>p.y+p.height-1));
    const box={x,y,width:right-x+1,height:bottom-y+1};
    const ink=parts.reduce((sum,p)=>sum+p.pixels.length,0);
    const density=ink/(box.width*box.height);
    if(Math.min(box.width,box.height)<48*scale || Math.max(box.width,box.height)>500*scale ||
        Math.max(box.width,box.height)>Math.min(box.width,box.height)*4 || density<.12 || density>.60 ||
        parts.some(p=>p.pixels.length>ink*.62)) continue;
    const leftEdge=frame(x,-1,y,bottom,true), rightEdge=frame(right,1,y,bottom,true);
    const topEdge=frame(y,-1,x,right,false), bottomEdge=frame(bottom,1,x,right,false);
    if(leftEdge===null && rightEdge===null && topEdge===null && bottomEdge===null) continue;
    // 창틀·옷 주름의 흰 면은 경계 바깥 밝기가 제각각이다. 한 바탕 위에서 돌출된 획만 남긴다.
    const samples=new Uint32Array(256);
    let sampled=0;
    const stride=Math.round(Math.max(4*scale,Math.min(10*scale,Math.min(box.width,box.height)*.05)));
    for(const part of parts) for(const i of part.pixels) {
      const col=i%width, row=Math.floor(i/width);
      for(const [dx,dy] of directions) {
        const farX=col+dx*stride, farY=row+dy*stride;
        if(farX<0 || farY<0 || farX>=width || farY>=height) continue;
        const near=(i+dx+dy*width)*channels, far=(farY*width+farX)*channels;
        if(Math.min(data[near],data[near+1],data[near+2])>=216) continue;
        samples[Math.min(data[far],data[far+1],data[far+2])]++;
        sampled++;
      }
    }
    let lo=0, hi=0, sum=0;
    for(let v=0; v<256 && sum<sampled*.8; v++) {
      sum+=samples[v];
      if(sum<sampled*.2) lo=v+1;
      hi=v;
    }
    if(!sampled || hi>205 || hi-lo>65) continue;
    result.push({box,parts, left:leftEdge??0, right:rightEdge??width-1, top:topEdge??0, bottom:bottomEdge??height-1});
  }
  return result;
}

const directions=[[-1,0],[1,0],[0,-1],[0,1]];

export function clippedSignInk(word:Word, width:number, height:number) {
  const mask=new Uint8Array(width*height);
  let sx=0, sy=0, xx=0, yy=0, xy=0, n=0, x0=width, x1=0, y0=height, y1=0;
  const radius=Math.max(3,Math.min(7,Math.round(Math.min(word.box.width,word.box.height)*.032)));
  for(const part of word.parts) for(const i of part.pixels) {
    const x=i%width, y=Math.floor(i/width);
    sx+=x; sy+=y; xx+=x*x; yy+=y*y; xy+=x*y; n++;
    for(let row=Math.max(word.top,y-radius); row<=Math.min(word.bottom,y+radius); row++) {
      for(let col=Math.max(word.left,x-radius); col<=Math.min(word.right,x+radius); col++) {
        if((col-x)**2+(row-y)**2>radius**2) continue;
        mask[row*width+col]=1; x0=Math.min(x0,col); x1=Math.max(x1,col); y0=Math.min(y0,row); y1=Math.max(y1,row);
      }
    }
  }
  const angle=.5*Math.atan2(2*(xy-sx*sy/n),xx-yy-(sx*sx-sy*sy)/n);
  const surface={x:word.left,y:word.top,width:word.right-word.left+1,height:word.bottom-word.top+1};
  return {box:{x:x0,y:y0,width:x1-x0+1,height:y1-y0+1},mask,angle,lightInk:true,surface};
}
