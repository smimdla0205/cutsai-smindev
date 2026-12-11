import { clippedSignInk, clippedSignWords } from './clipped-signs';
import type { WebtoonRegion } from './webtoon';

type Component = { pixels: number[]; x: number; y: number; w: number; h: number; rg: number; bg: number };
type SignInk = { box: WebtoonRegion['box']; mask: Uint8Array; angle: number; lightInk: boolean; surface?: WebtoonRegion['box'] };
const axis = [[1, 0], [0, 1], [1, 1], [1, -1]];

// 표지판의 완만한 명암 변화와, 양옆 바탕에서 동시에 튀어나오는 글자 획을 구분한다.
export function findSignLettering(data: Uint8Array | Uint8ClampedArray, width: number, height: number,
  channels: 3 | 4, source: string, imageWidth=750): SignInk | null {
  const count = Array.from(source.matchAll(/[\p{L}\p{N}]/gu)).length;
  const length = width * height;
  if (!count || width < 16 || height < 16 || length > 180000 || data.length !== length * channels) return null;
  const clipped = clippedSignWords(data, width, height, channels, imageWidth);
  if (clipped.length === 1 && clipped[0].parts.length <= count * 6) return clippedSignInk(clipped[0], width, height);
  const gray = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    const p = i * channels;
    gray[i] = (data[p] + 2 * data[p + 1] + data[p + 2]) / 4;
  }
  const distance = Math.max(4, Math.min(10, Math.round(Math.min(width, height) * .055)));
  const strokes = new Int8Array(length);
  for (let y = distance; y < height - distance; y++) for (let x = distance; x < width - distance; x++) {
    const i = y * width + x;
    let light = 0, dark = 0, relative = 0;
    for (const [dx, dy] of axis) {
      const offset = (dy * width + dx) * distance;
      const a = gray[i] - gray[i - offset], b = gray[i] - gray[i + offset];
      relative += a + b;
      light = Math.max(light, Math.min(a, b));
      dark = Math.max(dark, Math.min(-a, -b));
    }
    if (light > 29 && relative > 8*13) strokes[i] = 1;
    else if (dark > 29 && relative < -8*13) strokes[i] = -1;
  }
  const seen = new Uint8Array(length);
  const candidates: { part: Component; polarity: number }[] = [];
  for (let seed = 0; seed < length; seed++) {
    const polarity = strokes[seed];
    if (!polarity || seen[seed]) continue;
    const pixels = [seed];
    seen[seed] = 1;
    let x0 = width, x1 = 0, y0 = height, y1 = 0, rg = 0, bg = 0;
    for (let n = 0; n < pixels.length; n++) {
      const i = pixels[n], x = i % width, y = Math.floor(i / width), p = i * channels;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      rg += data[p] - data[p + 1]; bg += data[p + 2] - data[p + 1];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const k = i + dy * width + dx;
        if (!seen[k] && strokes[k] === polarity) { seen[k] = 1; pixels.push(k); }
      }
    }
    const w = x1 - x0 + 1, h = y1 - y0 + 1;
    if (x0 <= distance || y0 <= distance || x1 >= width-distance-1 || y1 >= height-distance-1 ||
      pixels.length < 18 || Math.min(w,h)<4 || Math.max(w,h)>Math.min(w,h)*8 ||
      pixels.length>w*h*.87 || pixels.length<w*h*.08) continue;
    candidates.push({ polarity, part:{pixels,x:x0,y:y0,w,h,rg:rg/pixels.length,bg:bg/pixels.length} });
  }
  if (!candidates.length || candidates.length > 90) return null;
  const groups: { parts: Component[]; size: number; polarity: number }[] = [];
  const remaining = new Set(candidates);
  for (const start of remaining) {
    const group = new Set([start]);
    remaining.delete(start);
    for (const a of group) for (const b of remaining) {
      if (a.polarity!==b.polarity || Math.abs(a.part.rg-b.part.rg)>19 || Math.abs(a.part.bg-b.part.bg)>19) continue;
      const dx = Math.max(0,a.part.x-b.part.x-b.part.w,b.part.x-a.part.x-a.part.w);
      const dy = Math.max(0,a.part.y-b.part.y-b.part.h,b.part.y-a.part.y-a.part.h);
      if (Math.hypot(dx,dy)>Math.max(a.part.w,a.part.h,b.part.w,b.part.h)*.63) continue;
      group.add(b);remaining.delete(b);
    }
    const parts = [...group].map(item=>item.part);
    const size = parts.reduce((sum,part)=>sum+part.pixels.length,0);
    if(parts.length >= Math.min(count,3) && parts.length <= count*6 && size >= 36*count) {
      const x0=Math.min(...parts.map(p=>p.x)),y0=Math.min(...parts.map(p=>p.y));
      const x1=Math.max(...parts.map(p=>p.x+p.w)),y1=Math.max(...parts.map(p=>p.y+p.h));
      const surface:number[]=[];
      for(let y=y0;y<y1;y+=3) for(let x=x0;x<x1;x+=3) surface.push(gray[y*width+x]);
      surface.sort((a,b)=>a-b);
      let total=0;
      for(const p of parts) for(const i of p.pixels) total+=gray[i];
      if (start.polarity*(total/size-surface[Math.floor(surface.length/2)])<29) continue;
      groups.push({parts,size,polarity:start.polarity});
    }
  }
  groups.sort((a,b)=>b.size-a.size);
  const group = groups[0];
  if (!group || (groups[1] && groups[1].size > group.size*.7)) return null;
  const mask = new Uint8Array(length);
  let sx=0,sy=0,sxx=0,syy=0,sxy=0,minX=width,maxX=0,minY=height,maxY=0;
  for(const part of group.parts) for(const i of part.pixels) {
    const x=i%width,y=Math.floor(i/width);
    sx+=x;sy+=y;sxx+=x*x;syy+=y*y;sxy+=x*y;
    for(let dy=-3;dy<=3;dy++) for(let dx=-3;dx<=3;dx++){
      if(dx*dx+dy*dy>10) continue;
      mask[i+dy*width+dx]=1;
      minX=Math.min(minX,x+dx);maxX=Math.max(maxX,x+dx);minY=Math.min(minY,y+dy);maxY=Math.max(maxY,y+dy);
    }
  }
  const n=group.size, vx=sxx-sx*sx/n, vy=syy-sy*sy/n, cov=sxy-sx*sy/n;
  const angle = .5*Math.atan2(2*cov,vx-vy);
  return {box:{x:minX,y:minY,width:maxX-minX+1,height:maxY-minY+1},mask,angle,lightInk:group.polarity===1};
}
