export type MaskedInk = { box: { x: number; y: number; width: number; height: number }; mask: Uint8Array; darkInk: boolean };
type Stroke = { x: number; y: number; w: number; h: number; count: number; core: number };
const directions = [[1, 0], [0, 1], [-1, 0], [0, -1]];

// 옅은 회색 배경에서는 획 바깥의 흰 테두리도 배경도 밝다.
// 가장자리의 밝기가 정점을 지난 뒤 주변색으로 안정되는 지점까지 재어 둘을 구분한다.
function paleRimEnd(light: Uint8Array, pos: number, delta: number, first: number, room: number) {
  let peak = 0;
  const last = Math.min(room - 1, first + 9);
  for (let step = first; step <= last; step++) {
    const value = light[pos + step * delta];
    if (value < 142) break;
    if (peak >= 218 && value <= peak - 12 && Math.abs(light[pos + (step + 1) * delta] - value) <= 12) {
      return step;
    }
    if (step <= first + 4) peak = Math.max(peak, value);
  }
  return 0;
}

// 짙은 획과 밝은 외곽선(또는 그 반대)을 함께 확인한다. 외곽선 너머의 그림은 마스크에 넣지 않는다.
function outlinedStrokes(data: Uint8Array | Uint8ClampedArray, width: number, height: number,
  channels: 3 | 4, paint: boolean, punctuation: boolean, coreOnly = false) {
  const size = width * height;
  const tone = new Uint8Array(size);
  const light = new Uint8Array(size);
  let palePixels = 0;
  for (let i = 0; i < size; i++) {
    const p = i * channels;
    if (channels === 4 && data[p + 3] < 245) continue;
    const hi = Math.max(data[p], data[p + 1], data[p + 2]), lo = Math.min(data[p], data[p + 1], data[p + 2]);
    light[i] = lo;
    if (lo >= 170 && lo <= 238 && hi-lo < 38) palePixels++;
    if (hi <= 82) tone[i] = 1;
    else if (lo >= 193) tone[i] = 2;
  }
  const radius = Math.min(12, Math.max(4, Math.round(Math.min(width, height) * .04)));
  const queue = new Int32Array(size);
  const visited = new Uint8Array(size);
  const masks = paint ? [new Uint8Array(size), new Uint8Array(size)] : [];
  const components: Stroke[] = [];
  for (let seed = 0; seed < size; seed++) {
    const core = tone[seed];
    if (!core || visited[seed]) continue;
    const rim = 3 - core;
    let count = 1, left = width, right = 0, top = height, bottom = 0;
    visited[seed] = 1; queue[0] = seed;
    for (let i = 0; i < count; i++) {
      const pos = queue[i], x = pos % width, y = Math.floor(pos / width);
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      for (const [dx, dy] of directions) {
        const nx = x + dx, ny = y + dy, next = ny * width + nx;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height || visited[next] || tone[next] !== core) continue;
        visited[next] = 1; queue[count++] = next;
      }
    }
    const cw = right-left+1, ch = bottom-top+1;
    const dot = punctuation && cw <= 7 && ch <= 7 && Math.max(cw,ch) <= 3*Math.min(cw,ch);
    if (!left || !top || right >= width-1 || bottom >= height-1 || count > size*.46 ||
        (!dot && (count < 6 || Math.min(cw,ch) < 2 || Math.max(cw,ch) < 4))) continue;
    const boundaries: number[] = [];
    const paleBackground = core === 1 && palePixels > size * .42;
    let edges = 0, ringHits = 0, boundedHits = 0;
    const lengths: number[] = [];
    for (let i = 0; i < count; i++) {
      const pos = queue[i], x = pos % width, y = Math.floor(pos / width);
      for (let j = 0; j < directions.length; j++) {
        const [dx, dy] = directions[j], delta = dy*width+dx;
        if (tone[pos + delta] === core) continue;
        edges++;
        const room = dx === 1 ? width-1-x : dx === -1 ? x : dy === 1 ? height-1-y : y;
        let first = 1;
        while (first <= Math.min(3,room) && tone[pos + first*delta] !== rim) {
          if (tone[pos + first*delta] === core) break;
          first++;
        }
        if (first > Math.min(3,room) || tone[pos + first*delta] !== rim) continue;
        ringHits++;
        if (paleBackground || (!paint && core === 1)) {
          const end = paleRimEnd(light,pos,delta,first,room);
          if (end || paleBackground) {
            if (end) { boundedHits++; lengths.push(end); }
            if (paint) boundaries.push(pos,j,end || Math.min(room,radius+2));
            continue;
          }
        }
        let last = first;
        while (last < Math.min(radius+2,room) && tone[pos + (last+1)*delta] === rim) last++;
        // 실제로 얇은 테두리가 끝나고 다른 색 배경이 나오는 방향이 충분해야 한다.
        if (last < Math.min(radius+2,room) && tone[pos + (last+1)*delta] === 0) {
          boundedHits++; lengths.push(last);
        }
        if (paint) boundaries.push(pos,j,Math.min(room,last+1));
      }
    }
    if (ringHits < edges*(dot ? .8 : .66) || boundedHits < edges*(dot ? .35 : .18)) continue;
    components.push({ x:left, y:top, w:cw, h:ch, count, core });
    if (!paint) continue;
    lengths.sort((a,b)=>a-b);
    const limit = Math.min(radius+1, lengths[Math.floor(lengths.length*.75)] + 2);
    const mask = masks[core-1];
    for (let i = 0; i < count; i++) mask[queue[i]] = 1;
    if (coreOnly) continue;
    for (let i = 0; i < boundaries.length; i += 3) {
      const pos = boundaries[i], [dx,dy] = directions[boundaries[i+1]];
      for (let d = 1; d <= Math.min(limit,boundaries[i+2]); d++) mask[pos + d*(dy*width+dx)] = 1;
    }
  }
  return { components, masks, palePixels };
}

// 넓은 장면에서 찾은 획을 같은 색의 가까운 묶음끼리 연결해, 모델의 초안과 별개로 읽을 위치를 제안한다.
export function outlinedStrokeGroups(data: Uint8Array, width: number, height: number) {
  if (width < 8 || height < 8 || width*height > 1_800_000 || data.length !== width*height*3) return [];
  const {components} = outlinedStrokes(data,width,height,3,false,true);
  if (components.length > 3000) return [];
  const remaining = new Set(components.filter(c => c.w <= width*.94 && c.h <= height*.94));
  const dots = components.filter(c=>c.w<=7 && c.h<=7);
  const boxes = [];
  for (const seed of remaining) {
    const group = [seed];
    remaining.delete(seed);
    for (const p of group) for (const c of remaining) {
      if (c.core !== p.core) continue;
      const gapX = Math.max(0, p.x - c.x - c.w, c.x - p.x - p.w);
      const gapY = Math.max(0, p.y - c.y - c.h, c.y - p.y - p.h);
      const reach = Math.max(5, Math.min(Math.max(p.w,p.h),Math.max(c.w,c.h))*.54);
      if (Math.hypot(gapX,gapY) <= reach) { group.push(c); remaining.delete(c); }
    }
    if (group.length < 2 || group.length > 100) continue;
    const primaryCount = Math.max(...group.map(c=>c.count));
    if (group.filter(c=>c.count>=Math.max(6,primaryCount*.008)).length < 2) continue;
    const x = Math.min(...group.map(c=>c.x)), y = Math.min(...group.map(c=>c.y));
    let right = Math.max(...group.map(c=>c.x+c.w)), bottom = Math.max(...group.map(c=>c.y+c.h));
    // 가로로 붙은 이중 점이 작은 압축 화소로 남아 있는 경우 두 점까지 같은 문구로 읽힌다.
    const span = Math.min(right-x,bottom-y);
    const ends = dots.filter(c=>c.core===seed.core && c.x>=right && c.x+c.w<=right+span*.75 &&
      c.y>=y-span*.1 && c.y+c.h<=bottom+span*.1);
    const paired = ends.filter(c=>ends.some(d=>Math.abs(d.x-c.x)>Math.max(c.w,d.w) &&
      Math.abs(d.x-c.x)<=span*.42 && Math.abs(c.y-d.y)<=span*.18));
    if (paired.length) {
      right = Math.max(right,...paired.map(c=>c.x+c.w));
      bottom = Math.max(bottom,...paired.map(c=>c.y+c.h));
    }
    const w = right-x, h = bottom-y;
    const area = w*h, ink = group.reduce((sum,c)=>sum+c.count,0);
    if (Math.min(w,h)<12 || Math.max(w,h)<21 || w>width*.94 || h>height*.94 || ink<50 || ink<area*.045 || ink>area*.82) continue;
    boxes.push({ x,y,width:w,height:h,ink,core:seed.core });
  }
  return boxes.sort((a,b)=>b.ink-a.ink);
}

// 흰 여백에서 안쪽으로 들어갈 때 영역 전체를 가로지르는 짙은 컷 경계선이 있으면
// 그 선까지 원화로 고정한다. 여백에 실제 획이 인쇄된 경우는 연속선으로 인정하지 않는다.
function preserveFrameEdges(mask: Uint8Array, data: Uint8Array | Uint8ClampedArray,
  width: number, height: number, channels: number) {
  function scan(start: number, inward: number, along: number, length: number, depth: number) {
    let whiteLines = 0, transition = 0;
    for (let d=0;d<Math.floor(depth*.45);d++) {
      let light = 0, dark = 0;
      const base = start+d*inward;
      for (let j=0;j<length;j++) {
        const p=(base+j*along)*channels;
        if (Math.min(data[p],data[p+1],data[p+2])>=235) light++;
        if (Math.max(data[p],data[p+1],data[p+2])<=100) dark++;
      }
      if (!transition && light>=length*.98) { whiteLines++; continue; }
      if (whiteLines<3 || ++transition>6) return;
      if (dark<length*.92) continue;
      // 컷 선의 안쪽 경계까지 포함하고 바로 안쪽의 그림은 유지한다.
      let end = d;
      for (let k=d+1;k<=Math.min(d+4,depth-1);k++) {
        let matches = 0;
        for (let j=0;j<length;j++) {
          const p=(start+k*inward+j*along)*channels;
          if (Math.max(data[p],data[p+1],data[p+2])<=100) matches++;
        }
        if (matches<length*.92) break;
        end=k;
      }
      for (let k=0;k<=end;k++) for (let j=0;j<length;j++) mask[start+k*inward+j*along]=0;
      return;
    }
  }
  scan(0,1,width,height,width);
  scan(width-1,-1,width,height,width);
  scan(0,width,1,width,height);
  scan((height-1)*width,-width,1,width,height);
}

export function findOutlinedLettering(data: Uint8Array | Uint8ClampedArray, width: number,
  height: number, channels: 3 | 4, source?: string, candidateCore?: number, coreOnly = false): MaskedInk | null {
  const size = width * height;
  const symbols = source === undefined ? 2 : Array.from(source.matchAll(/[\p{L}\p{N}]/gu)).length;
  if (!symbols || width < 8 || height < 8 || size > 1_000_000 || data.length !== size * channels) return null;
  const {components, masks, palePixels} = outlinedStrokes(data,width,height,channels,true,
    source === undefined || /[.!?…]/u.test(source), coreOnly);
  if (!components.length) return null;
  // 여러 군데에 흩어진 하이라이트나 너무 작은 색점만으로 효과음을 확정하지 않는다.
  // 축소하면 흰 외곽선 한 덩어리가 검은 낱획 하나보다 커질 수 있다. 문구 전체의 획을 기준으로 색을 정한다.
  const counts = [0,0,0];
  for (const part of components) counts[part.core] += part.count;
  const core = candidateCore ?? (counts[1] >= counts[2] ? 1 : 2);
  const selected = components.filter(c=>c.core===core);
  if (!selected.length) return null;
  const biggest = selected.reduce((a,b)=>a.count>b.count?a:b);
  if (selected.length < Math.ceil(symbols*.6) ||
      (selected.length===1 && biggest.count>biggest.w*biggest.h*.65)) return null;
  const span = Math.max(biggest.w,biggest.h);
  if (span < 7 || selected.length > 128) return null;
  const joined = new Set([biggest]);
  for (const part of joined) for (const c of selected) {
    if (joined.has(c)) continue;
    const dx = Math.max(0,part.x-c.x-c.w,c.x-part.x-part.w);
    const dy = Math.max(0,part.y-c.y-c.h,c.y-part.y-part.h);
    if (Math.hypot(dx,dy) <= span*.95) joined.add(c);
  }
  if (joined.size !== selected.length) return null;
  // 압축과 안티앨리어싱으로 생긴 획 가장자리의 혼합색까지 포함해야 복원색 표본에 흰 테두리가 새지 않는다.
  const stroke = masks[biggest.core - 1];
  const mask = stroke.slice();
  const bleed=coreOnly ? 0 : biggest.core===1 && palePixels>size*.42 ? 3 : 2;
  for (let i = 0; i < size; i++) {
    if (!stroke[i]) continue;
    const x = i % width, y = Math.floor(i / width);
    if (x < bleed || y < bleed || x >= width - bleed || y >= height - bleed) return null;
    if (stroke[i - 1] && stroke[i + 1] && stroke[i - width] && stroke[i + width]) continue;
    for (let dy = -bleed; dy <= bleed; dy++) for (let dx = -bleed; dx <= bleed; dx++) {
      if (dx * dx + dy * dy <= bleed*bleed+1) mask[i + dy * width + dx] = 1;
    }
  }
  preserveFrameEdges(mask,data,width,height,channels);
  let x0=width,y0=height,x1=-1,y1=-1, masked=0;
  for (let i=0;i<size;i++) if (mask[i]) {
    const x=i%width, y=Math.floor(i/width);
    x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);masked++;
  }
  if (masked < 32 || masked > size*.75 || x0 < 1 || y0 < 1 || x1 >= width-1 || y1 >= height-1) return null;
  return {box:{x:x0,y:y0,width:x1-x0+1,height:y1-y0+1},mask,darkInk:biggest.core===1};
}

// 외곽선 없는 손글씨가 흰 바탕과 회색 바탕에 걸치면, 흰 바탕 쪽 획만 외곽선처럼 보여 일부만 잡힌다.
// 회색 바탕 위의 테두리 없는 획이 같은 줄에 있을 때만 손글씨로 보고, 같은 줄로 이어지는 글자 크기의 짙은 획을 모은다.
// 이어진 끝을 창 안에서 다 볼 수 없으면 null 을 돌려준다.
export function extendPlainLettering(data: Uint8Array | Uint8ClampedArray, width: number, height: number,
  channels: 3 | 4, found: MaskedInk): MaskedInk | null {
  if (!found.darkInk) return found;
  const size = width * height;
  const dark = (i: number) => Math.max(data[i*channels], data[i*channels+1], data[i*channels+2]) <= 82;
  type Part = { x0: number; y0: number; x1: number; y1: number; start: number; end: number; seed: boolean; edge: boolean };
  const parts: Part[] = [];
  const label = new Uint8Array(size), queue = new Int32Array(size);
  let tail = 0;
  for (let start = 0; start < size; start++) {
    if (label[start] || !dark(start)) continue;
    const part = { x0: width, y0: height, x1: -1, y1: -1, start: tail, end: tail, seed: false, edge: false };
    let inMask = 0;
    label[start] = 1; queue[tail++] = start;
    for (let i = part.start; i < tail; i++) {
      const pos = queue[i], x = pos % width, y = (pos - x) / width;
      part.x0 = Math.min(part.x0, x); part.x1 = Math.max(part.x1, x);
      part.y0 = Math.min(part.y0, y); part.y1 = Math.max(part.y1, y);
      if (found.mask[pos]) inMask++;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy, next = ny * width + nx;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height || label[next] || !dark(next)) continue;
        label[next] = 1; queue[tail++] = next;
      }
    }
    part.end = tail;
    // 확인한 획 마스크의 번진 가장자리만 닿은 그림 선은 출발점으로 삼지 않는다.
    part.seed = inMask >= (part.end - part.start) * .5;
    part.edge = !part.x0 || !part.y0 || part.x1 === width - 1 || part.y1 === height - 1;
    parts.push(part);
  }
  const seeds = parts.filter(part => part.seed);
  if (!seeds.length) return found;
  const extent = (part: Part) => Math.max(part.x1 - part.x0 + 1, part.y1 - part.y0 + 1);
  const span = Math.max(...seeds.map(extent));
  const reach = Math.max(4, span * .6), slack = span * .25;
  const group = { x0: Math.min(...seeds.map(p => p.x0)), y0: Math.min(...seeds.map(p => p.y0)),
    x1: Math.max(...seeds.map(p => p.x1)), y1: Math.max(...seeds.map(p => p.y1)) };
  // 글자 획은 종이 위에 있다. 획을 둘러싼 2px 테두리 중 밝은 화소의 비율을 잰다.
  const paper = (part: Part) => {
    let ring = 0, light = 0;
    for (let y = part.y0 - 2; y <= part.y1 + 2; y++) for (let x = part.x0 - 2; x <= part.x1 + 2; x++) {
      if (x < 0 || y < 0 || x >= width || y >= height || (x >= part.x0 && x <= part.x1 && y >= part.y0 && y <= part.y1)) continue;
      const p = (y * width + x) * channels;
      ring++;
      if (Math.min(data[p], data[p+1], data[p+2]) >= 150) light++;
    }
    return light / ring;
  };
  // 획 가장자리에서 3px 안에 흰 화소가 있는 방향의 비율. 외곽선 판정과 같은 기준이다.
  const rimmed = (part: Part) => {
    let edges = 0, rims = 0;
    for (let i = part.start; i < part.end; i++) {
      const pos = queue[i], x = pos % width, y = (pos - x) / width;
      for (const [dx, dy] of directions) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height || dark(ny * width + nx)) continue;
        edges++;
        for (let step = 1; step <= 3; step++) {
          const sx = x + dx * step, sy = y + dy * step;
          if (sx < 0 || sy < 0 || sx >= width || sy >= height || dark(sy * width + sx)) break;
          const p = (sy * width + sx) * channels;
          if (Math.min(data[p], data[p+1], data[p+2]) >= 193) { rims++; break; }
        }
      }
    }
    return rims / edges;
  };
  // 흰 종이 위의 머리카락·동작 표시·말풍선 대사와 컷 테두리는 같은 줄에 있어도 손글씨의 근거로 삼지 않는다.
  let plain = false;
  const added: Part[] = [];
  for (let grown = true; grown;) {
    grown = false;
    for (const part of parts) {
      if (part.seed || added.includes(part) || extent(part) > span * 1.6 || part.end - part.start < 4) continue;
      const dx = Math.max(group.x0 - part.x1 - 1, part.x0 - group.x1 - 1, 0);
      const dy = Math.max(group.y0 - part.y1 - 1, part.y0 - group.y1 - 1, 0);
      // 떨어진 획은 같은 행에서 옆으로 이어질 때만 더한다. 아래위로는 받침처럼 바로 붙은 획만 더한다.
      // 효과음 위아래에 떨어져 있는 짧은 선은 움직임을 나타낸 그림일 수 있다.
      if (dx > reach || dy > Math.max(2, span * .15)) continue;
      const cx = (part.x0 + part.x1) / 2, cy = (part.y0 + part.y1) / 2;
      const light = paper(part);
      if ((dx > 0 && (dy > 0 || cy < group.y0 - slack || cy > group.y1 + slack)) ||
          (dy > 0 && (cx < group.x0 - slack || cx > group.x1 + slack)) || light < .6) continue;
      // 손글씨로 확인한 뒤에는 흰 바탕 쪽의 획(점 등)도 같은 글씨로 더한다.
      if (!plain && (extent(part) < span * .4 || light < .8 || rimmed(part) >= .66)) continue;
      plain = true;
      // 창 끝에 걸린 획이 있거나 묶음이 지나치게 길면 효과음 전체를 확인할 수 없다.
      if (part.edge || added.length === 24) return null;
      added.push(part);
      grown = true;
      group.x0 = Math.min(group.x0, part.x0); group.x1 = Math.max(group.x1, part.x1);
      group.y0 = Math.min(group.y0, part.y0); group.y1 = Math.max(group.y1, part.y1);
    }
  }
  if (!added.length) return found;
  // 이어진 묶음이 창 끝 가까이까지 오면 그 너머의 획을 볼 수 없다.
  if (group.x0 < reach || group.y0 < reach || group.x1 > width - 1 - reach || group.y1 > height - 1 - reach) return null;
  // 더한 획의 안티앨리어싱 가장자리까지 지운다.
  const mask = found.mask.slice();
  for (const part of added) for (let i = part.start; i < part.end; i++) {
    const pos = queue[i], x = pos % width, y = (pos - x) / width;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      if (dx * dx + dy * dy <= 5 && x + dx >= 0 && y + dy >= 0 && x + dx < width && y + dy < height) mask[(y + dy) * width + x + dx] = 1;
    }
  }
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let i = 0; i < size; i++) if (mask[i]) {
    const x = i % width, y = (i - x) / width;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return { box: { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }, mask, darkInk: true };
}
