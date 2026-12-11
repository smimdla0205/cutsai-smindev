import type { WebtoonRegion } from '../webtoon';
import { clippedSignWords } from '../clipped-signs';
import { findOutlinedLettering, outlinedStrokeGroups } from '../outlined-lettering';

type Box = WebtoonRegion['box'];
type Image = { pixels: Buffer; width: number; height: number };
type Shape = Box & { count: number };
type Candidate = { box: Box; score: number };

function union(a: Box, b: Box): Box {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y };
}

// 위에서 아래로 수집한 획을 근접한 행 안에서만 비교해 묶는다.
function nearbyGroups<T extends Box>(parts: T[], margin: number, neighbors: (a: T, b: T) => boolean) {
  const parents = parts.map((_, i) => i);
  function root(i: number) {
    while (parents[i] !== i) { parents[i] = parents[parents[i]]; i = parents[i]; }
    return i;
  }
  for (let i = 0; i < parts.length; i++) {
    const a = parts[i];
    for (let j = i + 1; j < parts.length; j++) {
      const b = parts[j];
      if (b.y > a.y + a.height + margin) break;
      if (neighbors(a, b)) parents[root(j)] = root(i);
    }
  }
  const groups = new Map<number, T[]>();
  parts.forEach((part, i) => {
    const key = root(i), group = groups.get(key);
    if (group) group.push(part);
    else groups.set(key, [part]);
  });
  return groups.values();
}

// 균일한 면과 개별 글자 획에 같은 연결요소 순회를 사용한다.
function flood(w: number, h: number, seen: Uint8Array, queue: Int32Array, seed: number, belongs: (i: number) => boolean): Shape {
  queue[0] = seed; seen[seed] = 1;
  let count = 1, left = w, right = -1, top = h, bottom = -1;
  const visit = (i: number) => {
    if (!seen[i] && belongs(i)) { seen[i] = 1; queue[count++] = i; }
  };
  for (let i = 0; i < count; i++) {
    const k = queue[i], x = k % w, y = Math.floor(k / w);
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
    if (x) visit(k - 1);
    if (x < w - 1) visit(k + 1);
    if (y) visit(k - w);
    if (y < h - 1) visit(k + w);
  }
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1, count };
}

function panelText(image: Image, seen: Uint8Array, queue: Int32Array, darkCaption = false) {
  const { width: w, height: h, pixels } = image;
  const found: Candidate[] = [];
  const tolerance = darkCaption ? 5 : 20;
  seen.fill(0);
  for (let seed = 0; seed < w * h; seed++) {
    if (seen[seed]) continue;
    const p = seed * 3, red = pixels[p], green = pixels[p + 1], blue = pixels[p + 2];
    if (darkCaption && Math.max(red,green,blue) > 138) continue;
    const samePaper = (q: number) => Math.max(Math.abs(red - pixels[q*3]), Math.abs(green - pixels[q*3+1]), Math.abs(blue - pixels[q*3+2])) <= tolerance;
    const patch = flood(w, h, seen, queue, seed, samePaper);
    // 검은 독백 상자가 비슷한 밝기의 원화에 붙어 있어도, 인쇄된 면 자체는 색이 일정하다.
    if (darkCaption && (patch.width < 32 || patch.width < patch.height * 1.3 ||
        patch.count < patch.width * patch.height * .71)) continue;
    if (patch.width < 20 || patch.height < 13 || patch.width > .91 * w || patch.height > .5 * w ||
        patch.count < patch.width * patch.height * .42 || patch.count < 350) continue;
    const left = new Int32Array(patch.height).fill(w), right = new Int32Array(patch.height).fill(-1);
    const first = new Int32Array(patch.width).fill(h), last = new Int32Array(patch.width).fill(-1);
    for (let i = 0; i < patch.count; i++) {
      const k = queue[i], x = k % w, y = Math.floor(k / w), row = y - patch.y, col = x - patch.x;
      left[row] = Math.min(left[row], x); right[row] = Math.max(right[row], x);
      first[col] = Math.min(first[col], y); last[col] = Math.max(last[col], y);
    }
    let minX = w, maxX = -1, minY = h, maxY = -1, dark = 0, bright = 0;
    for (let row = 1; row + 1 < patch.height; row++) {
      const y = patch.y + row;
      for (let x = left[row] + 2; x < right[row] - 1; x++) {
        if (y < first[x - patch.x] + 2 || y > last[x - patch.x] - 2) continue;
        const k = (y * w + x) * 3;
        const contrast = (pixels[k] - red + pixels[k+1] - green + pixels[k+2] - blue) / 3;
        if (Math.abs(contrast) < 60) continue;
        if (contrast > 0) bright++; else dark++;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
    }
    const width = maxX - minX + 1, height = maxY - minY + 1, ink = dark + bright;
    if (darkCaption && (dark || width < Math.max(16, height * 1.35) || minX-patch.x < 3 ||
        patch.x+patch.width-maxX < 3 || minY-patch.y < 3 || patch.y+patch.height-maxY < 3)) continue;
    if (width < 6 || height < 5 || width >= patch.width * .94 || height >= patch.height * .87 ||
        ink < 15 || Math.min(dark, bright) > ink * .08 || ink < width * height * .09 || ink > width * height * .79) continue;
    found.push({ box: { x: minX, y: minY, width, height }, score: 2 + patch.count / (patch.width * patch.height) });
  }
  return found;
}

function brightFraction(image: Image, box: Box) {
  let light = 0, count = 0;
  const sample = (x: number, y: number) => {
    if (x < 0 || x >= image.width || y < 0 || y >= image.height) return;
    const i = (y * image.width + x) * 3;
    if (Math.min(image.pixels[i], image.pixels[i+1], image.pixels[i+2]) > 210) light++;
    count++;
  };
  for (let i = 0; i < 12; i++) {
    const x = box.x + Math.floor((box.width - 1) * i / 11), y = box.y + Math.floor((box.height - 1) * i / 11);
    sample(x, box.y - 2); sample(x, box.y + box.height + 1); sample(box.x - 2, y); sample(box.x + box.width + 1, y);
  }
  return count ? light / count : 0;
}

function openWords(image: Image, seen: Uint8Array, queue: Int32Array) {
  const { width: w, height: h, pixels } = image;
  const parts: Shape[] = [];
  const dark = (i: number) => Math.max(pixels[3*i], pixels[3*i+1], pixels[3*i+2]) < 135;
  seen.fill(0);
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || !dark(i)) continue;
    const p = flood(w, h, seen, queue, i, dark);
    if (p.count < 4 || p.width > w * .13 || p.height > w * .10 || p.height < 3 || p.width < 2 ||
        p.width > p.height * 8 || p.height > p.width * 8 || brightFraction(image, p) < .34) continue;
    parts.push(p);
    if (parts.length > 3200) return [];
  }
  const clusters = nearbyGroups(parts, 6, (a, b) => {
    const gapX = Math.max(a.x - b.x - b.width, b.x - a.x - a.width);
    const gapY = Math.max(a.y - b.y - b.height, b.y - a.y - a.height);
    const size = Math.max(a.height, b.height);
    return (gapY < -.22 * Math.min(a.height, b.height) && gapX < Math.min(size * .65, w * .032)) ||
      (gapX < -1 && gapY < size * .34);
  });
  return [...clusters].flatMap(group => {
    const box = group.reduce((b, p) => union(b, p), group[0] as Box);
    const count = group.length, ink = group.reduce((sum,p) => sum + p.count, 0);
    const fill = ink / (box.width * box.height), quiet = brightFraction(image, box);
    if (count < 3 || box.width < box.height || box.width > w * .56 || box.height < 7 || fill < .12 || fill > .72 || quiet < .72) return [];
    return [{ box, score: 1 + quiet + Math.min(count, 20) / 50 }];
  });
}

// 비스듬한 표지처럼 배경색이 서서히 변하는 곳에서는 주변 양옆보다 밝은 획을 모은다.
// 획의 색, 글자 사이 간격, 방향이 맞는 묶음만 독립 판독 후보로 삼는다.
function tiltedWords(image: Image, seen: Uint8Array, queue: Int32Array): Candidate[] {
  const { width: w, height: h, pixels } = image;
  const lum = new Uint8Array(w*h), mask = new Uint8Array(w*h);
  for (let i = 0; i < lum.length; i++) lum[i] = (pixels[i*3] + pixels[i*3+1]*2 + pixels[i*3+2]) / 4;
  const radius = Math.max(3, Math.min(10, Math.round(w*.01)));
  const shifts = [radius, radius*w, radius*(w+1), radius*(w-1)];
  for (let y = radius; y < h-radius; y++) for (let x = radius; x < w-radius; x++) {
    const i = y*w+x;
    let contrast = 0, sum = 0;
    for (const d of shifts) {
      const a = lum[i] - lum[i-d], b = lum[i] - lum[i+d];
      contrast = Math.max(contrast, Math.min(a,b)); sum += a+b;
    }
    if (contrast >= 30 && sum >= 110) mask[i] = 1;
  }
  seen.fill(0);
  const parts: (Shape & { rg: number; bg: number })[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || seen[i]) continue;
    const part = flood(w,h,seen,queue,i,k => !!mask[k]);
    const area = part.width*part.height;
    if (part.count < 22 || Math.min(part.width,part.height) < 5 || Math.max(part.width,part.height) > w*.11 ||
        part.count < area*.10 || part.count > area*.85) continue;
    let rg = 0, bg = 0;
    for (let k = 0; k < part.count; k++) {
      const p = queue[k]*3;
      rg += pixels[p] - pixels[p+1]; bg += pixels[p+2] - pixels[p+1];
    }
    parts.push({ ...part, rg: rg/part.count, bg: bg/part.count });
    if (parts.length > 3200) return [];
  }
  const clusters = nearbyGroups(parts, w * .07, (a,b) => {
    if (Math.abs(a.rg-b.rg) > 18 || Math.abs(a.bg-b.bg) > 18) return false;
    const dx = Math.max(0, a.x-b.x-b.width, b.x-a.x-a.width);
    const dy = Math.max(0, a.y-b.y-b.height, b.y-a.y-a.height);
    return Math.hypot(dx,dy) <= .60*Math.max(a.width,a.height,b.width,b.height);
  });
  const result: Candidate[] = [];
  for (const cluster of clusters) {
    if (cluster.length < 3 || cluster.length > 20) continue;
    const box = cluster.reduce((b,p) => union(b,p),cluster[0] as Box);
    const n = cluster.reduce((sum,p) => sum + p.count,0);
    if (n < 120 || box.width < w*.04 || box.height < w*.05 || box.width > w*.3 || box.height > w*.35 ||
        n < box.width*box.height*.10 || n > box.width*box.height*.65) continue;
    let sx=0,sy=0,sxx=0,syy=0,sxy=0;
    for (const p of cluster) {
      const x = p.x + p.width/2, y = p.y + p.height/2;
      sx += p.count*x; sy += p.count*y; sxx += p.count*x*x; syy += p.count*y*y; sxy += p.count*x*y;
    }
    const correlation = Math.abs(sxy-sx*sy/n) / Math.sqrt(Math.max(1,(sxx-sx*sx/n)*(syy-sy*sy/n)));
    if (correlation < .53) continue;
    result.push({ box, score: .5 + correlation });
  }
  return result;
}

function analysisImage(tile: Image) {
  const step = Math.max(1, Math.ceil(tile.width / 1100), Math.ceil(Math.sqrt(tile.width * tile.height / 1_800_000)));
  const w = Math.ceil(tile.width / step), h = Math.ceil(tile.height / step);
  let image = tile;
  if (step > 1) {
    const pixels = Buffer.allocUnsafe(w*h*3);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const src = (y * step * tile.width + x * step) * 3, dst = (y * w + x) * 3;
      pixels[dst] = tile.pixels[src]; pixels[dst+1] = tile.pixels[src+1]; pixels[dst+2] = tile.pixels[src+2];
    }
    image = { width: w, height: h, pixels };
  }
  return { image, step };
}

export function outlinedEffectCandidates(tile: Image): Box[] {
  const { image, step } = analysisImage(tile);
  const groups = outlinedStrokeGroups(image.pixels,image.width,image.height);
  const results: Box[] = [];
  // 무늬가 많은 한쪽 컷이 정밀 마스크 예산을 전부 차지하지 않도록 화면을 나누어 순회한다.
  const bands = Array.from({length:6},()=>[] as typeof groups);
  for (const group of groups) {
    const row = Math.min(2,Math.floor((group.y+group.height/2)*3/image.height));
    const col = Math.min(1,Math.floor((group.x+group.width/2)*2/image.width));
    bands[row*2+col].push(group);
  }
  const proposals: typeof groups = [];
  for (let rank=0;proposals.length<Math.min(48,groups.length);rank++) {
    for (const band of bands) if (band[rank]) proposals.push(band[rank]);
  }
  for (const group of proposals) {
    const margin = Math.max(10,Math.ceil(Math.min(group.width,group.height)*.18));
    const x = Math.max(0,group.x-margin), y = Math.max(0,group.y-margin);
    const width=Math.min(image.width,group.x+group.width+margin)-x;
    const height=Math.min(image.height,group.y+group.height+margin)-y;
    const pixels = Buffer.allocUnsafe(width*height*3);
    for (let row=0;row<height;row++) {
      const offset=((row+y)*image.width+x)*3;
      image.pixels.copy(pixels,row*width*3,offset,offset+width*3);
    }
    const mask = findOutlinedLettering(pixels,width,height,3,undefined,group.core)?.box;
    const tolerance = Math.max(2,Math.min(5,Math.min(group.width,group.height)*.04));
    if (!mask || mask.x+x>group.x+tolerance || mask.y+y>group.y+tolerance ||
      mask.x+x+mask.width<group.x+group.width-tolerance || mask.y+y+mask.height<group.y+group.height-tolerance) continue;
    const left = (mask.x+x)*step, top = (mask.y+y)*step;
    const box = {x:left,y:top,width:Math.min(mask.width*step,tile.width-left),height:Math.min(mask.height*step,tile.height-top)};
    if (!results.some(b=>b.x===box.x && b.y===box.y && b.width===box.width && b.height===box.height)) results.push(box);
    if (results.length===24) break;
  }
  return results;
}

export function sceneTextCandidates(tile: Image): Box[] {
  const {image,step} = analysisImage(tile);
  const {width:w,height:h}=image;
  const seen = new Uint8Array(w*h), queue = new Int32Array(w*h);
  const clipped = clippedSignWords(image.pixels, w, h, 3, w).map(word => ({ box:word.box, score:2.9 }));
  const candidates = [...panelText(image, seen, queue), ...panelText(image, seen, queue, true),
    ...openWords(image, seen, queue), ...tiltedWords(image, seen, queue), ...clipped]
    .sort((a,b) => b.score - a.score);
  const result: Box[] = [];
  for (const { box } of candidates) {
    const x = Math.max(0, (box.x - 2) * step), y = Math.max(0, (box.y - 2) * step);
    const rect = { x, y, width: Math.min(tile.width, (box.x + box.width + 2) * step) - x,
      height: Math.min(tile.height, (box.y + box.height + 2) * step) - y };
    if (result.some(b => Math.abs(b.x - x) <= step*4 && Math.abs(b.y - y) <= step*4 &&
      Math.abs(b.width - rect.width) <= step*7 && Math.abs(b.height - rect.height) <= step*7)) continue;
    result.push(rect);
    if (result.length >= 24) break;
  }
  return result;
}
