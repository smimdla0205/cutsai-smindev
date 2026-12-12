import type { OpenImage } from "@/components/image-upload";
import type { Locale } from "@/lib/episode";
import type { WebtoonRegion, WebtoonResult } from "@/lib/webtoon";
import { extendPlainLettering, findOutlinedLettering } from "./outlined-lettering";
import { findSignLettering } from "./sign-lettering";

type Box = WebtoonRegion["box"];
type Neighbor = Box & { tentative: boolean };
type TextPlan = { lines: string[]; size: number; advance: number; vertical: boolean; effect: boolean };
type PlacedRegion = { region: WebtoonRegion; box: Box; ink: Box; patch: HTMLCanvasElement | null; text: TextPlan | null; color: string; outline?: string; angle?: number; partialPatch?: boolean };
type ArtPart = { kind: "art"; top: number; height: number; marks: PlacedRegion[]; patches: PlacedRegion[] };
export type PaintedPart = ArtPart;
export type LetteredRow = { art: ArtPart; parts: [ArtPart] };
export type LetteredBook = { art: HTMLImageElement; width: number; height: number; rows: LetteredRow[]; hints: Map<string, string>; unplaced: Set<string> };

const font = '"Malgun Gothic", "Hiragino Kaku Gothic ProN", "Microsoft JhengHei", sans-serif';
const bounds = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

function setFont(ctx: CanvasRenderingContext2D, size: number, effect: boolean) {
  ctx.font = (effect ? "italic 900 " : "700 ") + size + "px " + font;
}

function context(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("이 브라우저에서 이미지를 그릴 수 없어요.");
  return ctx;
}

const segmenter = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, { granularity: "grapheme" }) : null;
function* characters(word: string) {
  if (segmenter) for (const part of segmenter.segment(word)) yield part.segment;
  else yield* word;
}

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines = Infinity) {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r\n?|\n/u)) {
    let line = "";
    for (const [word] of paragraph.matchAll(/\s+|\S+/gu)) {
      const pieces = ctx.measureText(word).width > maxWidth ? characters(word) : [word];
      for (const piece of pieces) {
        if (line && ctx.measureText(line + piece).width > maxWidth) {
          lines.push(line.trimEnd());
          if (lines.length > maxLines) return lines;
          line = piece.trimStart();
        } else line += piece;
      }
    }
    lines.push(line.trimEnd());
    if (lines.length > maxLines) return lines;
  }
  return lines;
}

function columns(text: string, capacity: number, limit: number) {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r\n?|\n/u)) {
    let column = "";
    let count = 0;
    for (const char of characters(paragraph)) {
      if (count === capacity) {
        lines.push(column);
        if (lines.length > limit) return lines;
        column = "";
        count = 0;
      }
      column += char;
      count++;
    }
    lines.push(column);
    if (lines.length > limit) return lines;
  }
  return lines;
}

function fit(ctx: CanvasRenderingContext2D, region: WebtoonRegion, box: Box, width: number, locale: Locale, inset = false, outlinedEffect = false, sourceLineHeight = Infinity): TextPlan | null {
  const effect = region.kind === "sfx";
  const vertical = locale === "ja" && region.kind === "speech" && (region.vertical ?? box.height > box.width * 1.15);
  const innerWidth = inset ? box.width - (region.kind === "label" ? 0 : 2) : box.width * .9;
  const innerHeight = inset ? box.height - 2 : box.height * .92;
  const pageMinimum = Math.max(8, Math.round(width * .024));
  const localMinimum = outlinedEffect ? Math.max(12, Math.round(Math.min(box.width, box.height) * .22))
    : inset ? (region.kind === "label" ? 10 : Math.max(12, Math.round(box.height * .14))) : pageMinimum;
  // 평평한 바탕에서 잰 글자 높이를 기준으로 작은 표기와 여러 줄 대사의 최소 크기를 정한다.
  const measuredMinimum = !inset && !effect ? Math.max(region.kind === "label" ? 10 : 12, Math.ceil(sourceLineHeight * .55)) : Infinity;
  // 검수자가 확정한 작은 글씨는 회차의 전체 폭이 아닌 실제 식자 영역을 기준으로 축소한다.
  const approvedMinimum = region.manualPlacement
    ? Math.max(8, Math.ceil(Math.min(box.height, box.width) * .18)) : Infinity;
  const minimum = Math.min(pageMinimum, localMinimum, measuredMinimum, approvedMinimum);
  // 원래 활자의 범위가 확인된 효과음은 업로드한 이미지의 폭과 무관하게 그 자리에 맞춘다.
  const pageLimit = outlinedEffect ? Infinity : Math.round(width * (effect ? .075 : .052));
  // 짧은 번역문도 원문의 활자 위계를 유지한다. 말풍선 안 여백은 긴 문구의 줄바꿈에 쓴다.
  const typeLimit = Math.max(minimum, Math.round(sourceLineHeight));
  const maximum = Math.min(pageLimit, typeLimit, Math.floor(Math.min(innerHeight, innerWidth)),
    region.kind === "label" ? Math.max(12, Math.round(box.height * .65)) : Infinity);
  const step = Math.max(1, Math.floor((maximum - minimum) / 48));
  if (region.kind === "label" && !region.target.includes("\n")) {
    for (let size=maximum;size>=minimum;size--) {
      setFont(ctx,size,false);
      const advance=Math.ceil(size*1.15);
      if (advance<=innerHeight && ctx.measureText(region.target).width<=innerWidth) {
        return { lines:[region.target],size,advance,vertical:false,effect:false };
      }
    }
  }
  const englishWords=locale==="en" && /\p{Script=Latin}/u.test(region.target);
  if (effect || englishWords) {
    const words = region.target.match(/\S+/gu) ?? [];
    for (let size = maximum; size >= minimum; size--) {
      setFont(ctx, size, effect);
      const advance = Math.ceil(size * (inset ? 1.15 : 1.17));
      const limit = Math.floor(innerHeight / advance);
      if (!limit || words.some(word => ctx.measureText(word).width > innerWidth)) continue;
      const lines = wrap(ctx, region.target, innerWidth, limit);
      if (lines.length <= limit) return { lines, size, advance, vertical: false, effect };
    }
    if (englishWords) return null;
  }
  for (let size = maximum; size >= minimum; size = size === minimum ? minimum - 1 : Math.max(minimum, size - step)) {
    setFont(ctx, size, effect);
    const advance = Math.ceil(size * (inset ? 1.15 : 1.17));
    const limit = Math.floor((vertical ? innerWidth : innerHeight) / advance);
    if (limit < 1) continue;
    const lines = vertical
      ? columns(region.target, Math.floor(innerHeight / size), limit)
      : wrap(ctx, region.target, innerWidth, limit);
    if (lines.length <= limit && (vertical || lines.every(line => ctx.measureText(line).width <= innerWidth))) {
      return { lines, size, advance, vertical, effect };
    }
  }
  return null;
}

function occupied(others:Neighbor[],layout:Box,ink:Box) {
  return others.some(other=>{
    const area=other.tentative ? ink : layout;
    return other.x<area.x+area.width && other.x+other.width>area.x && other.y<area.y+area.height && other.y+other.height>area.y;
  });
}

// 원문 주변과 같은 색의 면을 따라간다. 밖으로 이어지는 여백은 말풍선 내부로 확정하지 않는다.
function speechInterior(art: HTMLImageElement, box: Box, others: Neighbor[], caption: boolean, label: boolean,
  partialLine: number, sourceLength: number) {
  const marginX = Math.max(art.naturalWidth * .21, box.height * 4.5, box.width * 1.45,
    partialLine ? Math.min(art.naturalWidth,box.height*(partialLine+4)) : 0,
    sourceLength>0 && box.width<art.naturalWidth*.25 && (caption || box.width<box.height*2.5)
      ? Math.min(art.naturalWidth*.68,box.height*14) : 0);
  const marginY = Math.max(art.naturalWidth * .17, box.height * 2, box.width * .85);
  const x0 = Math.max(0, Math.floor(box.x - marginX)), y0 = Math.max(0, Math.floor(box.y - marginY));
  const extentW = Math.min(art.naturalWidth, Math.ceil(box.x + box.width + marginX)) - x0;
  const extentH = Math.min(art.naturalHeight, Math.ceil(box.y + box.height + marginY)) - y0;
  const scale = Math.min(1, 600 / Math.max(extentW, extentH));
  const canvas = document.createElement("canvas");
  const w = canvas.width = Math.max(1, Math.round(extentW * scale));
  const h = canvas.height = Math.max(1, Math.round(extentH * scale));
  const sx = w / extentW, sy = h / extentH;
  const ctx = context(canvas);
  ctx.drawImage(art, x0, y0, extentW, extentH, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h).data;
  const edge: number[][] = [[],[],[]];
  function sampleEdge(x: number, y: number) {
    const col = bounds(Math.round((x-x0)*sx),0,w-1), row = bounds(Math.round((y-y0)*sy),0,h-1);
    const p = (row*w+col)*4;
    for (let c = 0; c < 3; c++) edge[c].push(rgba[p+c]);
  }
  for (let i = 0; i < 16; i++) {
    const x = box.x + (box.width-1)*i/15, y = box.y + (box.height-1)*i/15;
    sampleEdge(x,box.y); sampleEdge(x,box.y+box.height-1);
    sampleEdge(box.x,y); sampleEdge(box.x+box.width-1,y);
  }
  const bg = edge.map(values => values.sort((a,b)=>a-b)[Math.floor(values.length/2)]);
  const bright = Math.min(...bg) >= 229;
  const tolerance = Math.max(...bg) <= 55 ? 13 : 23;
  const paper = new Uint8Array(w * h);
  for (let i = 0; i < paper.length; i++) {
    const p = i * 4;
    const same = bright ? Math.min(rgba[p], rgba[p+1], rgba[p+2]) >= 229 :
      Math.max(Math.abs(bg[0]-rgba[p]),Math.abs(bg[1]-rgba[p+1]),Math.abs(bg[2]-rgba[p+2])) <= tolerance;
    paper[i] = Number(same && rgba[p+3] >= 250);
  }
  const queue = new Int32Array(paper.length);
  const push = (pos: number, end: number) => {
    if (!paper[pos]) return end;
    paper[pos] = 0;
    queue[end] = pos;
    return end + 1;
  };
  function scan(seed: number) {
    let end = push(seed, 0);
    if (!end) return null;
    const left = new Int32Array(h).fill(w), right = new Int32Array(h).fill(-1);
    let touchesEdge = false;
    for (let i = 0; i < end; i++) {
      const pos = queue[i], x = pos % w, y = Math.floor(pos / w);
      left[y] = Math.min(left[y], x); right[y] = Math.max(right[y], x);
      if (!x || !y || x === w - 1 || y === h - 1) touchesEdge = true;
      if (x > 0) end = push(pos - 1, end);
      if (x + 1 < w) end = push(pos + 1, end);
      if (y > 0) end = push(pos - w, end);
      if (y + 1 < h) end = push(pos + w, end);
    }
    if (touchesEdge || end < Math.max(70, box.width * box.height * sx * sy * .25)) return null;
    // 꼬리가 달린 말풍선도 폭이 충분한 몸통의 중앙을 사용한다.
    let widest = 0;
    for (let y = 0; y < h; y++) widest = Math.max(widest, right[y] - left[y] + 1);
    let top = h, bottom = -1;
    for (let y = 0; y < h; y++) if (right[y] - left[y] + 1 >= widest * .68) {
      top = Math.min(top, y); bottom = y;
    }
    const inset = Math.max(2, Math.round((bottom - top) * .035));
    top += inset; bottom -= inset;
    if (bottom <= top) return null;
    let l = 0, r = w - 1;
    for (let y = top; y <= bottom; y++) {
      l = Math.max(l, left[y] + inset); r = Math.min(r, right[y] - inset);
    }
    if (r <= l) return null;
    const toBox = (x: number, y: number, right: number, bottom: number): Box => {
      const px = x0 + Math.ceil(x / sx), py = y0 + Math.ceil(y / sy);
      return { x: px, y: py, width: x0 + Math.floor((right + 1) / sx) - px,
        height: y0 + Math.floor((bottom + 1) / sy) - py };
    };
    let layout = toBox(l, top, r, bottom);
    // 둥근 날짜 배지에서는 위·아래 둥근 모서리를 피한 가로 한 줄의 폭을 사용한다.
    if (label) {
      const trim = Math.round((bottom-top)*.14);
      let start = 0, end = w-1;
      for (let y=top+trim; y<=bottom-trim; y++) {
        start=Math.max(start,left[y]+inset); end=Math.min(end,right[y]-inset);
      }
      if (end>start && bottom-top-2*trim>=10) layout=toBox(start,top+trim,end,bottom-trim);
    }
    // 말풍선 바탕색을 벽으로 삼고, 바깥에서 닿지 않는 다른 색 획을 찾는다.
    // 같은 행의 양 끝을 잇기만 하면 꼬리나 기울어진 테두리까지 글자로 잡힌다.
    const visited = new Uint8Array(paper.length);
    const channels: number[][] = [[], [], []];
    for (let i = 0; i < end; i += Math.max(1, Math.floor(end / 512))) {
      for (let channel = 0; channel < 3; channel++) channels[channel].push(rgba[queue[i] * 4 + channel]);
    }
    const fill = channels.map(values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]);
    const light = fill[0]*.2126 + fill[1]*.7152 + fill[2]*.0722;
    for (let i = 0; i < end; i++) visited[queue[i]] = 1;
    // 획·테두리에서 떨어진 네 구역에서 바탕색이 같아야 압축으로 번진 옅은 색까지 정리한다.
    const deviations: number[][] = [[], [], [], []];
    for (let i = 0; i < end; i += Math.max(1,Math.floor(end / 1200))) {
      const pos=queue[i], x=pos%w, y=Math.floor(pos/w);
      if (x<2 || x>=w-2 || y<2 || y>=h-2) continue;
      if (![-2,0,2].every(dy => [-2,0,2].every(dx => visited[pos + dy*w + dx]===1))) continue;
      const q=Number(x>(l+r)/2)+2*Number(y>(top+bottom)/2);
      deviations[q].push(Math.max(...fill.map((v,c)=>Math.abs(v-rgba[pos*4+c]))));
    }
    const flatPaper = deviations.every(values=>{
      if (values.length<4) return false;
      values.sort((a,b)=>a-b);
      return values[Math.floor(values.length*.5)]<=5 && values[Math.floor(values.length*.9)]<=12;
    });
    let tail = 0;
    function outside(pos: number) {
      if (visited[pos]) return;
      visited[pos] = 2;
      queue[tail++] = pos;
    }
    outside(0);
    for (let i = 0; i < tail; i++) {
      const pos = queue[i], x = pos % w, y = Math.floor(pos / w);
      if (x > 0) outside(pos - 1);
      if (x + 1 < w) outside(pos + 1);
      if (y > 0) outside(pos - w);
      if (y + 1 < h) outside(pos + w);
    }
    let ix = w, iy = h, ir = -1, ib = -1, inkPixels = 0;
    const bands: { left:number; right:number; top:number; bottom:number }[] = [];
    let lastRow = -h;
    for (let y = 1; y < h - 1; y++) {
      const before = inkPixels;
      let rowLeft = w, rowRight = -1;
      for (let x = left[y]; x <= right[y]; x++) {
        if (visited[y * w + x]) continue;
        const p = (y * w + x) * 4;
        const shade = rgba[p]*.2126 + rgba[p+1]*.7152 + rgba[p+2]*.0722;
        if ((light > 142 ? light-shade : shade-light) < 60) continue;
        ix = Math.min(ix, x); iy = Math.min(iy, y); ir = Math.max(ir, x); ib = Math.max(ib, y); inkPixels++;
        rowLeft = Math.min(rowLeft,x); rowRight = Math.max(rowRight,x);
      }
      if (inkPixels > before) {
        if (!bands.length || y-lastRow>Math.max(2,Math.round(box.height*sy*.065))) {
          bands.push({left:rowLeft, right:rowRight, top:y, bottom:y});
        } else {
          const band = bands[bands.length-1];
          band.left = Math.min(band.left,rowLeft); band.right = Math.max(band.right,rowRight); band.bottom = y;
        }
        lastRow=y;
      }
    }
    if (inkPixels < 12 || iy < top - 2 || ib > bottom + 2) return null;
    const halo = flatPaper ? new Uint8Array(w*h) : null;
    const radius = Math.ceil(7*Math.max(sx,sy));
    if (halo) {
      for (let y=iy;y<=ib;y++) for (let x=ix;x<=ir;x++) {
        const pos=y*w+x;
        if (visited[pos]) continue;
        const p=pos*4;
        const shade=rgba[p]*.2126+rgba[p+1]*.7152+rgba[p+2]*.0722;
        if ((light>142 ? light-shade : shade-light)<60) continue;
        for (let dy=-radius;dy<=radius;dy++) for (let dx=-radius;dx<=radius;dx++) {
          if (dx*dx+dy*dy<=radius*radius && x+dx>=0 && x+dx<w && y+dy>=0 && y+dy<h) halo[pos+dy*w+dx]=1;
        }
      }
    }
    const padding=halo ? Math.max(2,radius) : 2;
    const ink = toBox(Math.max(0,ix-padding),Math.max(0,iy-padding),Math.min(w-1,ir+padding),Math.min(h-1,ib+padding));
    // 상자 전체가 닫히고 다른 번역 영역이 없을 때, 한 줄 문장 길이에 맞는 잘린 좌표를 넓힌다.
    const inkAspect=(ir-ix+1)*sy/((ib-iy+1)*sx);
    const lines = bands.length;
    if (partialLine && inkAspect*lines*lines < partialLine*.52) return null;
    const tallest = Math.max(...bands.map(b => b.bottom-b.top+1));
    const glyphWidths = bands.filter(b => b.bottom-b.top+1 >= tallest*.5)
      .reduce((sum,b) => sum+(b.right-b.left+1)*sy/(tallest*sx),0);
    if (sourceLength>0 && glyphWidths>sourceLength*1.8+1 &&
      ink.x<box.x+box.width && ink.x+ink.width>box.x) return "incomplete" as const;
    if (occupied(others,layout,ink)) return null;
    const extendedLine=partialLine>0 && inkAspect>=partialLine*.52 && inkAspect<=partialLine*1.8 &&
      ink.y<=box.y+box.height*.75 && ink.y+ink.height>=box.y+box.height*.25;
    if (ink.x >= box.x + box.width || ink.x + ink.width <= box.x ||
        ink.y >= box.y + box.height || ink.y + ink.height <= box.y ||
        (ink.width > box.width * 2 + 8 && !extendedLine) || ink.height > box.height * 2 + 8) return null;
    const patch = document.createElement("canvas");
    const patchScale = Math.min(1, 1024 / Math.max(ink.width, ink.height));
    patch.width = Math.max(1, Math.round(ink.width * patchScale));
    patch.height = Math.max(1, Math.round(ink.height * patchScale));
    const patchCtx = context(patch);
    patchCtx.drawImage(art, ink.x, ink.y, ink.width, ink.height, 0, 0, patch.width, patch.height);
    const cleaned = patchCtx.getImageData(0, 0, patch.width, patch.height);
    for (let y = 0; y < patch.height; y++) for (let x = 0; x < patch.width; x++) {
      const py = Math.floor((ink.y + (y + .5) * ink.height / patch.height - y0) * sy);
      const px = Math.floor((ink.x + (x + .5) * ink.width / patch.width - x0) * sx);
      // 축소 판독의 경계에 남은 안티앨리어싱 획도 한 픽셀 이내에서만 정리한다.
      const pos = py * w + px;
      const fringe = halo?.[pos] && visited[pos]===1 && visited[pos-1]!==2 && visited[pos+1]!==2 &&
        visited[pos-w]!==2 && visited[pos+w]!==2;
      if (!fringe && visited[pos] && visited[pos - 1] && visited[pos + 1] && visited[pos - w] && visited[pos + w]) continue;
      const p = (y * patch.width + x) * 4;
      for (let channel = 0; channel < 3; channel++) cleaned.data[p + channel] = fill[channel];
    }
    patchCtx.putImageData(cleaned, 0, 0);
    return { ink, layout, patch, light, lineHeight: tallest / sy };
  }
  // 두꺼운 글씨 안의 닫힌 구멍만 밟지 않도록 원문 가장자리의 종이도 확인한다.
  for (const fy of [.5, .18, .82, .03, .97]) for (const fx of [.5, .18, .82, .03, .97]) {
    const x = bounds(Math.floor((box.x + box.width * fx - x0) * sx), 0, w - 1);
    const y = bounds(Math.floor((box.y + box.height * fy - y0) * sy), 0, h - 1);
    const area = scan(y * w + x);
    if (area) return area;
  }
  // 검은 독백 상자가 그림의 검은 선과 이어질 때는 네 변의 균일한 바탕이 끝나는 곳을 각각 확인한다.
  if (caption && Math.max(...bg) < 100) {
    let left = bounds(Math.floor((box.x-x0)*sx),0,w-1), right = bounds(Math.ceil((box.x+box.width-x0)*sx)-1,0,w-1);
    let top = bounds(Math.floor((box.y-y0)*sy),0,h-1), bottom = bounds(Math.ceil((box.y+box.height-y0)*sy)-1,0,h-1);
    const strip = (horizontal: boolean, fixed: number, lo: number, hi: number) => {
      let matches=0, total=0;
      for (let n=lo;n<=hi;n+=Math.max(1,Math.floor((hi-lo)/100))) {
        const p=(horizontal ? fixed*w+n : n*w+fixed)*4;
        if (Math.max(Math.abs(rgba[p]-bg[0]),Math.abs(rgba[p+1]-bg[1]),Math.abs(rgba[p+2]-bg[2]))<=tolerance) matches++;
        total++;
      }
      return matches/total;
    };
    while (top>0 && strip(true,top-1,left,right)>.97) top--;
    while (bottom<h-1 && strip(true,bottom+1,left,right)>.97) bottom++;
    while (left>0 && strip(false,left-1,top,bottom)>.97) left--;
    while (right<w-1 && strip(false,right+1,top,bottom)>.97) right++;
    if (left<2 || right>w-3 || top<2 || bottom>h-3) return null;
    if ([strip(true,top-2,left,right),strip(true,bottom+2,left,right),
      strip(false,left-2,top,bottom),strip(false,right+2,top,bottom)].some(ratio=>ratio>.55)) return null;
    const inset=Math.max(3,Math.round((bottom-top)*.05));
    const layout = { x:x0+Math.ceil((left+inset)/sx), y:y0+Math.ceil((top+inset)/sy),
      width:Math.floor((right-left-2*inset)/sx), height:Math.floor((bottom-top-2*inset)/sy) };
    if (layout.width <= box.width || layout.height <= box.height || occupied(others,layout,box)) return null;
    const patch=cleanPatch(art,box);
    if (patch.hasInk && !patch.textured) return { ink:box, layout, patch:patch.canvas, light:patch.light, lineHeight:patch.lineHeight };
  }
  return null;
}

// 사각형 가장자리를 따라 얻은 색으로 원래 글자가 있던 영역을 채운다.
function cleanPatch(art: HTMLImageElement, box: Box, flatEffect = false) {
  const scale = Math.min(1, 600 / Math.max(box.width, box.height));
  const w = Math.max(1, Math.round(box.width * scale)), h = Math.max(1, Math.round(box.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = context(canvas);
  const x0 = Math.max(0, box.x - 2), y0 = Math.max(0, box.y - 2);
  const x1 = Math.min(art.naturalWidth, box.x + box.width + 2), y1 = Math.min(art.naturalHeight, box.y + box.height + 2);
  ctx.drawImage(art, x0, y0, x1 - x0, y1 - y0, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h);
  const src = pixels.data, output = ctx.createImageData(w, h);
  let original: Uint8ClampedArray | undefined;
  if (flatEffect) {
    ctx.drawImage(art, box.x, box.y, box.width, box.height, 0, 0, w, h);
    original = ctx.getImageData(0, 0, w, h).data;
  }
  const edges = [0, 0, 0, 0];
  const sums = [0,0,0], squares = [0,0,0];
  let samples = 0;
  function sampleEdge(i: number) {
    for (let c=0;c<3;c++) { sums[c]+=src[i+c]; squares[c]+=src[i+c]**2; }
    samples++;
  }
  for (let y=0;y<h;y++) { sampleEdge(y*w*4); sampleEdge((y*w+w-1)*4); }
  for (let x=0;x<w;x++) { sampleEdge(x*4); sampleEdge(((h-1)*w+x)*4); }
  const colorVariation = squares.some((sum,c)=>sum/samples-(sums[c]/samples)**2>25**2);
  // 반대편 모서리까지 뻗지 않도록 가까운 경계 표본에 가중치를 둔다.
  let sum = 0, squared = 0, contrastPixels = 0;
  let strongestContrast = 0, inkOffset = 0;
  let lineHeight = 0, activeRows = 0;
  for (let y = 0; y < h; y++) {
    const left = y * w * 4, right = left + (w - 1) * 4;
    const previous = contrastPixels;
    for (let x = 0; x < w; x++) {
      const top = x * 4, bottom = ((h - 1) * w + x) * 4;
      const topWeight = 1 / (y + 1) ** 2, bottomWeight = 1 / (h - y) ** 2;
      const leftWeight = 1 / (x + 1) ** 2, rightWeight = 1 / (w - x) ** 2;
      const total = topWeight + bottomWeight + leftWeight + rightWeight;
      for (let channel = 0; channel < 4; channel++) {
        edges[channel] = (src[top + channel] * topWeight + src[bottom + channel] * bottomWeight +
          src[left + channel] * leftWeight + src[right + channel] * rightWeight) / total;
        output.data[(y * w + x) * 4 + channel] = edges[channel];
      }
      const light = (edges[0] * .2126 + edges[1] * .7152 + edges[2] * .0722) * edges[3] / 255 + 255 - edges[3];
      sum += light; squared += light * light;
      const p = (y * w + x) * 4;
      const distance = (Math.abs(src[p] - edges[0]) + Math.abs(src[p + 1] - edges[1]) + Math.abs(src[p + 2] - edges[2])) / 3;
      if (distance > 60) contrastPixels++;
      if (original) {
        const contrast = Math.abs(original[p] - edges[0]) + Math.abs(original[p+1] - edges[1]) + Math.abs(original[p+2] - edges[2]);
        if (contrast > strongestContrast) { strongestContrast = contrast; inkOffset = p; }
      }
    }
    activeRows = contrastPixels - previous >= 2 ? activeRows + 1 : 0;
    lineHeight = Math.max(lineHeight, activeRows);
  }
  let mixedPixels = 0;
  if (original) {
    // 단색 효과음에는 바탕색, 잉크색, 그 사이의 혼합색만 있어야 한다. 다른 색의 그림은 보존한다.
    const background = output.data;
    for (let p = 0; p < original.length; p += 4) {
      let length = 0, dot = 0, difference = 0;
      for (let c = 0; c < 3; c++) {
        const ink = original[inkOffset+c] - background[p+c], observed = original[p+c] - background[p+c];
        length += ink * ink;
        dot += ink * observed;
        difference = Math.max(difference, Math.abs(observed));
      }
      if (difference <= 10) {
        background.set(original.subarray(p, p+4), p);
        continue;
      }
      const alpha = bounds(dot / Math.max(1, length), 0, 1);
      for (let c=0;c<3;c++) {
        const expected = background[p+c] + alpha * (original[inkOffset+c] - background[p+c]);
        if (Math.abs(original[p+c] - expected) > 27) { mixedPixels++; break; }
      }
    }
  }
  ctx.putImageData(output, 0, 0);
  const light = sum / (w * h);
  return { canvas, light, lineHeight:lineHeight*(y1-y0)/h, textured: colorVariation || squared / (w * h) - light * light > 25 ** 2 ||
      (flatEffect && (scale < 1 || mixedPixels > Math.max(3, w * h * .006))),
    hasInk: contrastPixels >= Math.max(4, Math.round(w * h * .012)) };
}

// 외곽선이 있는 효과음은 그림 전체를 메우지 않고, 확인한 획과 테두리만 주변 그림색으로 복원한다.
function cleanMaskedLettering(art: HTMLImageElement, box: Box, source: string, sign: boolean) {
  const pad = Math.max(8, Math.min(sign ? 18 : 32, Math.ceil(Math.min(box.width, box.height) * (sign ? .13 : .18))));
  let x0 = Math.max(0, box.x-pad), y0 = Math.max(0, box.y-pad);
  let w = Math.min(art.naturalWidth,box.x+box.width+pad)-x0;
  const h = Math.min(art.naturalHeight,box.y+box.height+pad)-y0;
  if (w*h > 1_000_000) return null;
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  let ctx = context(canvas);
  ctx.drawImage(art,x0,y0,w,h,0,0,w,h);
  let pixels = ctx.getImageData(0,0,w,h);
  const signInk = sign ? findSignLettering(pixels.data,w,h,4,source,art.naturalWidth) : null;
  let found = sign ? signInk : findOutlinedLettering(pixels.data,w,h,4,source);
  if (!found) return null;
  const seed = { x:x0+found.box.x, y:y0+found.box.y, width:found.box.width, height:found.box.height };
  if ("darkInk" in found && found.darkInk) {
    // 외곽선 없는 손글씨는 저장된 상자 밖으로 이어질 수 있다. 넓은 창에서 이어진 획을 확인한다.
    const reach = Math.max(48, Math.max(seed.width, seed.height) * 2);
    const left = Math.max(0, Math.min(x0, seed.x-reach)), top = Math.max(0, Math.min(y0, seed.y-reach));
    const wideW = Math.min(art.naturalWidth, Math.max(x0+w, seed.x+seed.width+reach))-left;
    const wideH = Math.min(art.naturalHeight, Math.max(y0+h, seed.y+seed.height+reach))-top;
    if (wideW*wideH <= 1_000_000) {
      const wide = document.createElement("canvas");
      wide.width = wideW; wide.height = wideH;
      const wideCtx = context(wide);
      wideCtx.drawImage(art,left,top,wideW,wideH,0,0,wideW,wideH);
      const widePixels = wideCtx.getImageData(0,0,wideW,wideH);
      const mask = new Uint8Array(wideW*wideH);
      for (let row = 0; row < h; row++) mask.set(found.mask.subarray(row*w,(row+1)*w),(row+y0-top)*wideW+x0-left);
      const plain = extendPlainLettering(widePixels.data,wideW,wideH,4,
        {...found, mask, box:{...found.box, x:found.box.x+x0-left, y:found.box.y+y0-top}});
      if (!plain) return null;
      if (plain.mask !== mask) {
        found = plain; ctx = wideCtx; pixels = widePixels; x0 = left; y0 = top; w = wideW;
      }
    }
  }
  const ink = { x:x0+found.box.x, y:y0+found.box.y, width:found.box.width, height:found.box.height };
  // 이어진 획까지 넓혔으면 처음 확인한 획이 상자와 맞는 것으로 충분하다.
  const matches = (rect: Box) => {
    const overlapW = Math.max(0, Math.min(rect.x+rect.width,box.x+box.width)-Math.max(rect.x,box.x));
    const overlapH = Math.max(0, Math.min(rect.y+rect.height,box.y+box.height)-Math.max(rect.y,box.y));
    const overlap = overlapW*overlapH;
    return overlap/(rect.width*rect.height+box.width*box.height-overlap) >= .64;
  };
  if (!matches(ink) && !matches(seed)) return null;
  if ("darkInk" in found) {
    // JPEG로 번진 테두리 색을 복원 표본으로 쓰면 점이 남는다.
    // 확인한 상자 안에서 획에 닿은 혼합색 두 픽셀까지 함께 메운다.
    const stroke = found.mask.slice();
    const { x, y, width, height } = found.box;
    for (let row = y; row < y + height; row++) for (let col = x; col < x + width; col++) {
      const i = row * w + col;
      const luma = (pixels.data[i*4] + pixels.data[i*4+1]*2 + pixels.data[i*4+2]) / 4;
      if (stroke[i] || (found.darkInk ? luma < 130 : luma > 125)) continue;
      for (let dy = -2; dy <= 2 && !found.mask[i]; dy++) for (let dx = -2; dx <= 2; dx++) {
        if (dx*dx + dy*dy <= 5 && stroke[i + dy*w + dx]) {
          found.mask[i] = 1;
          break;
        }
      }
    }
  }
  const patch = restoreMasked(ctx, pixels, found.mask, found.box, !sign, signInk?.surface);
  if (!patch) return null;
  return { ink, patch, darkInk: "darkInk" in found ? found.darkInk : !found.lightInk, angle: signInk?.angle };
}

function restoreMasked(ctx:CanvasRenderingContext2D, pixels:ImageData, mask:Uint8Array, ink:Box, bridgeEdges = false, surface?:Box) {
  const w=pixels.width, h=pixels.height;
  const painted = ctx.getImageData(ink.x,ink.y,ink.width,ink.height);
  const axes = [[1, 0], [0, 1], [1, 1], [1, -1]];
  function sampleRay(col: number, row: number, dx: number, dy: number) {
    for (let step = 1; ; step++) {
      const x = col + dx * step, y = row + dy * step;
      if (x < 0 || y < 0 || x >= w || y >= h) return null;
      if (surface && (x<surface.x || y<surface.y || x>=surface.x+surface.width || y>=surface.y+surface.height)) return null;
      const index = y * w + x;
      if (!mask[index]) return { p: index * 4, step };
    }
  }
  for (let y=0;y<ink.height;y++) for (let x=0;x<ink.width;x++) {
    const col=x+ink.x,row=y+ink.y;
    if (!mask[row*w+col]) continue;
    const rgb = [0,0,0,0];
    let total = 0;
    for (const [dx, dy] of axes) {
      const a = sampleRay(col, row, dx, dy), b = sampleRay(col, row, -dx, -dy);
      if (!a || !b) continue;
      const span = a.step + b.step;
      const difference = Math.max(...[0, 1, 2].map(c => Math.abs(pixels.data[a.p + c] - pixels.data[b.p + c])));
      // 양쪽 색이 이어지는 방향을 우선하면 획 아래 벽·격자의 모서리를 더 잘 유지한다.
      const weight = 1 / ((dx * dx + dy * dy) * span ** 2 * (1 + (difference / 5) ** 2));
      total += weight;
      for (let c = 0; c < 4; c++) {
        rgb[c] += weight * (pixels.data[a.p + c] * b.step + pixels.data[b.p + c] * a.step) / span;
      }
    }
    if (!total && surface) {
      // 컷 모서리에 잘린 획은 양쪽 표본이 모두 없을 수 있다. 테두리 안에 남은 바탕만 쓴다.
      for (const [dx, dy] of axes) for (const direction of [-1,1]) {
        const sample=sampleRay(col,row,dx*direction,dy*direction);
        if(!sample) continue;
        const weight=1/(sample.step**2*(dx*dx+dy*dy));
        total+=weight;
        for(let c=0;c<4;c++) rgb[c]+=weight*pixels.data[sample.p+c];
      }
    }
    if (!total) return null;
    const p=(y*ink.width+x)*4;
    for(let c=0;c<4;c++) painted.data[p+c]=rgb[c]/total;
  }
  if (bridgeEdges) continueArtworkEdges(painted, pixels, mask, ink);
  const patch = document.createElement("canvas");
  patch.width = ink.width;
  patch.height = ink.height;
  context(patch).putImageData(painted, 0, 0);
  return patch;
}

function continueArtworkEdges(painted: ImageData, pixels: ImageData, mask: Uint8Array, ink: Box) {
  const { width, height } = pixels;
  const pinned = new Uint8Array(ink.width * ink.height);
  const intensity = (i: number) => (pixels.data[i*4] + 2*pixels.data[i*4+1] + pixels.data[i*4+2]) / 4;

  // 글자 양쪽에서 계속 보이는 직선의 단면만 연결한다. 가려지지 않은
  // 중간 지점의 색이 다르면 별개의 선일 수 있으므로 연결하지 않는다.
  function bridgeLine(start: number, step: number, cross: number, length: number) {
    let prior = -1;
    for (let i = 2; i < length - 2; i++) {
      const index = start + i*step;
      if (mask[index]) continue;
      const center = intensity(index);
      const left = mask[index - 2*cross] ? 0 : intensity(index - 2*cross) - center;
      const right = mask[index + 2*cross] ? 0 : intensity(index + 2*cross) - center;
      if (Math.max(Math.abs(left), Math.abs(right)) < 20) continue;
      const stable = [-1, 1].some(d => !mask[index + d*step] && !mask[index + 2*d*step]
        && Math.abs(intensity(index + d*step) - center) < 12
        && Math.abs(intensity(index + 2*d*step) - center) < 16);
      if (!stable) continue;
      const from = prior;
      prior = i;
      if (from < 0 || i - from < 3) continue;
      const earlier = start + from*step;
      const earlierColor = intensity(earlier);
      if (Math.abs(earlierColor - center) >= 18) continue;
      const sameEdge = [-2, 2].some(d => {
        if (mask[earlier + d*cross] || mask[index + d*cross]) return false;
        const a = intensity(earlier + d*cross) - earlierColor;
        const b = intensity(index + d*cross) - center;
        return a*b > 0 && Math.min(Math.abs(a), Math.abs(b)) >= 16 && Math.abs(a-b) < 22;
      });
      if (!sameEdge) continue;
      let visible = 0;
      let conflicting = false;
      for (let k = from + 1; k < i; k++) {
        const j = start + k*step;
        if (mask[j]) continue;
        visible++;
        if (Math.abs(intensity(j) - center) > 21) { conflicting = true; break; }
      }
      if (conflicting || visible >= (i-from)*.6) continue;
      for (let k = from + 1; k < i; k++) {
        const j = start + k*step;
        if (!mask[j]) continue;
        const p = (Math.floor(j/width) - ink.y)*ink.width + j%width - ink.x;
        if (pinned[p]) continue;
        const fraction = (k-from)/(i-from);
        for (let c = 0; c < 3; c++) painted.data[p*4+c] =
          pixels.data[earlier*4+c]*(1-fraction) + pixels.data[index*4+c]*fraction;
        pinned[p] = 1;
      }
    }
  }
  for (let y = Math.max(ink.y, 2); y < Math.min(ink.y + ink.height, height-2); y++) bridgeLine(y*width, 1, width, width);
  for (let x = Math.max(ink.x, 2); x < Math.min(ink.x + ink.width, width-2); x++) bridgeLine(x, width, 1, height);
  for (const [dx,dy] of [[1,1],[-1,1],[1,2],[-1,2],[2,1],[-2,1]]) {
    const trace = (x: number, y: number) => {
      const horizontalSteps = dx > 0 ? (width-3-x)/dx : (x-2)/-dx;
      const length = 1 + Math.floor(Math.min(horizontalSteps, (height-3-y)/dy));
      if (length > 6) bridgeLine(y*width+x, dy*width+dx, Math.abs(dx)>dy ? width : 1, length);
    };
    for (let y = 2; y < 2+dy; y++) for (let x = 2; x < width-2; x++) trace(x,y);
    for (let y = 2+dy; y < height-2; y++) for (let offset = 0; offset < Math.abs(dx); offset++) {
      trace(dx > 0 ? 2+offset : width-3-offset, y);
    }
  }

  // 복원한 직선과 원화 픽셀은 고정하고 남은 획 내부만 주변 색으로 메운다.
  const movable = [];
  for (let y = 1; y < ink.height-1; y++) for (let x = 1; x < ink.width-1; x++) {
    const i = y*ink.width+x;
    if (!pinned[i] && mask[(y+ink.y)*width+x+ink.x]) movable.push(i*4);
  }
  const stride = ink.width*4;
  for (let pass = 0; pass < 18; pass++) for (const p of movable) for (let c = 0; c < 3; c++) {
    const i = p+c;
    painted.data[i] = (painted.data[i-4] + painted.data[i+4] + painted.data[i-stride] + painted.data[i+stride])/4;
  }
}

// 열린 말풍선은 확인된 원문 획만 지우고 주변 선을 만나는 지점까지 쓸 수 있는 면을 잰다.
function openBalloon(art: HTMLImageElement, box: Box, others: Neighbor[]) {
  const marginX = Math.ceil(box.width*.72), marginY = Math.ceil(box.height*1.9);
  const x0 = Math.max(0, box.x-marginX), y0 = Math.max(0,box.y-marginY);
  const w = Math.min(art.naturalWidth,box.x+box.width+marginX)-x0;
  const h = Math.min(art.naturalHeight,box.y+box.height+marginY)-y0;
  if (w*h>650000) return null;
  const canvas=document.createElement("canvas"); canvas.width=w; canvas.height=h;
  const ctx=context(canvas);
  ctx.drawImage(art,x0,y0,w,h,0,0,w,h);
  const pixels=ctx.getImageData(0,0,w,h), rgba=pixels.data;
  const left=box.x-x0, top=box.y-y0, right=left+box.width, bottom=top+box.height;
  if (left<3 || top<3 || right>w-3 || bottom>h-3) return null;
  const luma=(i:number)=>(rgba[i*4]+2*rgba[i*4+1]+rgba[i*4+2])/4;
  let bright=0, count=0, ix0=w,iy0=h,ix1=0,iy1=0;
  const mask=new Uint8Array(w*h);
  let lineHeight=0, activeRows=0;
  for(let y=top;y<bottom;y++) {
    const previous=count;
    for(let x=left;x<right;x++) {
      const value=luma(y*w+x);
      if(value>178) bright++;
      if(value>=115) continue;
      count++; ix0=Math.min(ix0,x); iy0=Math.min(iy0,y); ix1=Math.max(ix1,x); iy1=Math.max(iy1,y);
      for(let dy=-2;dy<=2;dy++) for(let dx=-2;dx<=2;dx++) if(dx*dx+dy*dy<=5) mask[(y+dy)*w+x+dx]=1;
    }
    activeRows=count-previous>=2 ? activeRows+1 : 0;
    lineHeight=Math.max(lineHeight,activeRows);
  }
  const area=box.width*box.height;
  if(bright<area*.53 || count<Math.max(12,area*.055) || count>area*.47 ||
    ix1-ix0<box.width*.6 || iy1-iy0<box.height*.42) return null;
  const paper=(x:number,y:number)=>{
    const p=(y*w+x)*4;
    return Math.min(rgba[p],rgba[p+1],rgba[p+2])>=166 && Math.max(rgba[p],rgba[p+1],rgba[p+2])-Math.min(rgba[p],rgba[p+1],rgba[p+2])<32;
  };
  const clear=(horizontal:boolean,fixed:number,lo:number,hi:number)=>{
    for(let n=lo;n<=hi;n++) if(!paper(horizontal?n:fixed,horizontal?fixed:n)) return false;
    return true;
  };
  let l=left-2,r=right+1,t=top-2,b=bottom+1, bounded=0;
  for(let step=0;step<Math.max(w,h);step++) {
    let growth=0;
    if(l>0 && clear(false,l-1,t,b)) {l--;growth++;}
    if(r<w-1 && clear(false,r+1,t,b)) {r++;growth++;}
    if(t>0 && clear(true,t-1,l,r)) {t--;growth++;}
    if(b<h-1 && clear(true,b+1,l,r)) {b++;growth++;}
    if(!growth) break;
  }
  for(const side of [l>0,r<w-1,t>0,b<h-1]) bounded+=Number(side);
  if(bounded<3 || (r-l)<box.width*1.1 || (b-t)<box.height*1.2) return null;
  const layout={x:x0+l+4,y:y0+t+4,width:r-l-7,height:b-t-7};
  if (occupied(others,layout,box)) return null;
  const local={x:ix0-2,y:iy0-2,width:ix1-ix0+5,height:iy1-iy0+5};
  const patch=restoreMasked(ctx,pixels,mask,local,true);
  if(!patch) return null;
  return {ink:{...local,x:x0+local.x,y:y0+local.y},layout,patch,light:255,lineHeight};
}

function drawText(ctx: CanvasRenderingContext2D, plan: TextPlan, box: Box, color: string, outline?: string) {
  const { size, advance, lines, effect, vertical } = plan;
  ctx.save();
  setFont(ctx, size, effect); ctx.fillStyle = color; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  if (vertical) {
    const glyphs: Record<string, string> = { "「": "﹁", "」": "﹂", "（": "︵", "）": "︶", "ー": "丨", "…": "︙" };
    const columns = lines.map(line => Array.from(characters(line)));
    const top = cy - Math.max(...columns.map(col => col.length)) * size / 2;
    columns.forEach((col, i) => col.forEach((c, j) => ctx.fillText(glyphs[c] ?? c, cx + ((columns.length - 1) / 2 - i) * advance, top + (j + .5) * size)));
  } else {
    ctx.strokeStyle = outline ?? color;
    ctx.lineJoin = "round"; ctx.lineWidth = Math.max(1.5,size*.09);
    lines.forEach((line,i) => {
      const y = cy + (i-(lines.length-1)/2)*advance;
      if (outline) ctx.strokeText(line,cx,y);
      ctx.fillText(line,cx,y);
    });
  }
  ctx.restore();
}

function reviewedLayout(box:Box,paper:NonNullable<WebtoonRegion['reviewedPaper']>) {
  const {text,angle}=paper;
  if(!text || ![text.x,text.y,text.width,text.height].every(Number.isFinite) ||
      (angle!==undefined && (!Number.isFinite(angle) || Math.abs(angle)>Math.PI)) ||
      text.x<0 || text.y<0 || text.width<1 || text.height<1 ||
      text.x+text.width>box.width || text.y+text.height>box.height)return null;
  return {...text,x:box.x+text.x,y:box.y+text.y};
}

// 경계를 확인한 종이의 각 행에서 바탕색을 얻어, 지정한 면 안의 잉크만 지운다.
function reviewedPaperPatch(art: HTMLImageElement, box: Box, paper: NonNullable<WebtoonRegion['reviewedPaper']>) {
  const {width,height}=box, {outline}=paper,layout=reviewedLayout(box,paper);
  if (!layout || width*height>1_000_000 || outline.length<3 || outline.length>64 ||
      !outline.every(([x,y])=>Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&y>=0&&x<=width&&y<=height)) return null;
  const patch=document.createElement('canvas');patch.width=width;patch.height=height;
  const ctx=context(patch);
  ctx.drawImage(art,box.x,box.y,width,height,0,0,width,height);
  const pixels=ctx.getImageData(0,0,width,height);
  const correction=ctx.createImageData(width,height);
  const sample=paper.surfaceSample;
  if(sample && (!Array.isArray(sample) || sample.length!==2 || !sample.every(Number.isInteger) ||
    sample[0]<0 || sample[1]<0 || sample[0]>=width || sample[1]>=height))return null;
  const sampled=sample && paper.mixedInk ? [0,1,2].map(c=>pixels.data[(sample[1]*width+sample[0])*4+c]) : null;
  let sum=0,count=0;
  for (let y=0;y<height;y++) {
    const crossings:number[]=[];
    for(let n=0;n<outline.length;n++){
      const [ax,ay]=outline[n], [bx,by]=outline[(n+1)%outline.length];
      if ((ay<=y+.5)===(by<=y+.5)) continue;
      crossings.push(ax+(bx-ax)*(y+.5-ay)/(by-ay));
    }
    crossings.sort((a,b)=>a-b);
    for(let k=0;k+1<crossings.length;k+=2){
      const l=Math.ceil(crossings[k]-.5),r=Math.ceil(crossings[k+1]-.5);
      if(r-l<3)continue;
      const channels:number[][]=[[],[],[]];
      for(let x=l;x<r;x++)for(let c=0;c<3;c++)channels[c].push(pixels.data[4*(y*width+x)+c]);
      // 조밀한 획이 행의 절반을 덮어도 원래 종이 바탕을 표본으로 삼는다.
      const percentile=paper.lightInk ? .14 : .86;
      const boundary=paper.mixedInk && !sampled ? channels.map(v=>{
        const edge=Math.min(4,Math.max(1,Math.floor(v.length/8)));
        return [v.slice(0,edge).sort((a,b)=>a-b)[Math.floor(edge/2)],
          v.slice(-edge).sort((a,b)=>a-b)[Math.floor(edge/2)]];
      }) : null;
      const fill=sampled ?? channels.map(v=>v.sort((a,b)=>a-b)[Math.floor((v.length-1)*percentile)]);
      const light=boundary ? boundary.map(([a,b])=>(a+b)/2) : fill;
      sum+=light[0]*.2126+light[1]*.7152+light[2]*.0722;count++;
      for(let x=l;x<r;x++){
        const i=4*(y*width+x);
        const background=boundary ? boundary.map(([left,right])=>left+(right-left)*(x-l)/(r-l-1)) : fill;
        if(sampled || background.some((v,c)=>paper.mixedInk ? Math.abs(pixels.data[i+c]-v)>4 : paper.lightInk?pixels.data[i+c]-v>4:v-pixels.data[i+c]>4)){
          for(let c=0;c<3;c++)correction.data[i+c]=background[c];
          correction.data[i+3]=pixels.data[i+3];
        }
      }
    }
  }
  if(!count)return null;
  ctx.putImageData(correction,0,0);
  return {patch,light:sum/count,layout};
}

// 수동 영역에 단색 말풍선이 있으면 테두리에 연결된 컷 선과 배경은 그대로 둔다.
function selectedBalloonPatch(art:HTMLImageElement,box:Box) {
  const {width:w,height:h}=box,pixels=w*h;
  if(w<12 || h<10 || pixels>350_000)return null;
  const patch=document.createElement('canvas');patch.width=w;patch.height=h;
  const ctx=context(patch);ctx.drawImage(art,box.x,box.y,w,h,0,0,w,h);
  const source=ctx.getImageData(0,0,w,h).data,output=ctx.createImageData(w,h);
  const counts=new Map<number,number>();let peak=0,winner=0;
  for(let i=0;i<pixels;i++){
    const p=i*4,bin=(source[p]>>3)<<10 | (source[p+1]>>3)<<5 | source[p+2]>>3;
    const count=(counts.get(bin)??0)+1;counts.set(bin,count);
    if(count>peak){winner=bin;peak=count;}
  }
  if(peak<pixels*.55)return null;
  const fill=[0,0,0],ink=new Uint8Array(pixels),queue=new Int32Array(pixels);
  for(let i=0;i<pixels;i++){
    const p=i*4,bin=(source[p]>>3)<<10 | (source[p+1]>>3)<<5 | source[p+2]>>3;
    if(bin===winner)for(let c=0;c<3;c++)fill[c]+=source[p+c];
  }
  for(let c=0;c<3;c++)fill[c]=Math.round(fill[c]/peak);
  for(let i=0;i<pixels;i++)ink[i]=Number(fill.some((channel,c)=>Math.abs(channel-source[i*4+c])>10));
  let erased=0;
  for(let i=0;i<pixels;i++){
    if(!ink[i])continue;
    let size=1,edge=false;queue[0]=i;ink[i]=0;
    for(let j=0;j<size;j++){
      const pos=queue[j],x=pos%w,y=Math.floor(pos/w);
      if(x===0 || y===0 || x===w-1 || y===h-1)edge=true;
      for(let yy=Math.max(0,y-1);yy<=Math.min(h-1,y+1);yy++)for(let xx=Math.max(0,x-1);xx<=Math.min(w-1,x+1);xx++){
        const next=yy*w+xx;if(ink[next]){ink[next]=0;queue[size++]=next;}
      }
    }
    if(edge || size>pixels*.16)continue;
    for(let j=0;j<size;j++){
      const p=queue[j]*4;for(let c=0;c<3;c++)output.data[p+c]=fill[c];
      output.data[p+3]=source[p+3];
    }
    erased+=size;
  }
  if(erased<6)return null;
  ctx.putImageData(output,0,0);
  return {canvas:patch,light:fill[0]*.2126+fill[1]*.7152+fill[2]*.0722,hasInk:true,textured:false};
}

// 반투명 말풍선은 뒤의 컷 선에서 종이색이 나뉜다. 이미 확인한 글자에서 이어지는 글자 획을
// 원본 해상도에서 따라가고, 주변 방사선이나 두 번째 말풍선까지 연결되지 않도록 제한한다.
function extendSplitBalloon(art:HTMLImageElement,box:Box,closed:{ink:Box;layout:Box;lineHeight:number;light:number},others:Neighbor[]) {
  const old=closed.ink;
  if(closed.light<165 || old.width>=box.width*.86 && old.height>=box.height*.86)return null;
  const line=closed.lineHeight;
  if(line<7 || line>90 || box.width*box.height>190000)return null;
  const pad=Math.ceil(Math.min(line*.6,14)),left=Math.max(0,box.x-pad),top=Math.max(0,box.y-pad);
  const w=Math.min(art.naturalWidth,box.x+box.width+pad)-left,h=Math.min(art.naturalHeight,box.y+box.height+pad)-top;
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const ctx=context(canvas);ctx.drawImage(art,left,top,w,h,0,0,w,h);
  const pixels=ctx.getImageData(0,0,w,h),data=pixels.data,ink=new Uint8Array(w*h),stack=new Int32Array(w*h);
  const gray=(i:number)=>(data[i*4]+data[i*4+1]*2+data[i*4+2])/4;
  for(let i=0;i<ink.length;i++)ink[i]=Number(gray(i)<111);
  type Glyph={l:number;r:number;t:number;b:number;points:number[];used:boolean};
  const glyphs:Glyph[]=[];
  for(let i=0;i<ink.length;i++){
    if(!ink[i])continue;
    let size=1,l=w,r=-1,t=h,b=-1;stack[0]=i;ink[i]=0;
    for(let j=0;j<size;j++){
      const pos=stack[j],x=pos%w,y=Math.floor(pos/w);
      l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
      for(let yy=Math.max(0,y-1);yy<=Math.min(h-1,y+1);yy++)for(let xx=Math.max(0,x-1);xx<=Math.min(w-1,x+1);xx++){
        const next=yy*w+xx;if(ink[next]){ink[next]=0;stack[size++]=next;}
      }
    }
    const cx=left+(l+r)/2,cy=top+(t+b)/2;
    if(!l||!t||r===w-1||b===h-1||size<2||r-l>line*2.9||b-t>line*1.65||
       cx<box.x ||cx>box.x+box.width||cy<box.y||cy>box.y+box.height)continue;
    const ring=[[l-2,t-2],[l-2,b+2],[r+2,t-2],[r+2,b+2]];
    const brightCorners=ring.filter(([x,y])=>gray(bounds(y,0,h-1)*w+bounds(x,0,w-1))>173).length;
    const compact=(r-l+1)<2*(b-t+1) && (b-t+1)<2*(r-l+1) && size>(r-l+1)*(b-t+1)*.29;
    if(brightCorners<(compact?2:3))continue;
    glyphs.push({l,r,t,b,points:Array.from(stack.slice(0,size)),used:false});
  }
  if(glyphs.length>450)return null;
  const found:Glyph[]=[];
  for(const g of glyphs){
    if(g.l+left>=old.x-2 && g.r+left<=old.x+old.width+2 && g.t+top>=old.y-2 && g.b+top<=old.y+old.height+2){
      g.used=true;found.push(g);
    }
  }
  const seeds=found.length;if(!seeds)return null;
  for(let j=0;j<found.length;j++)for(const g of glyphs){
    if(g.used)continue;
    const prev=found[j],dx=Math.max(0,prev.l-g.r,g.l-prev.r),dy=Math.max(0,prev.t-g.b,g.t-prev.b);
    if(dx>line*.43 || dy>line*.72 || dx+dy>line*.80)continue;
    g.used=true;found.push(g);
  }
  if(found.length===seeds)return null;
  const mask=new Uint8Array(w*h);
  let l=w,r=-1,t=h,b=-1,extra=0;
  for(const g of found)for(const p of g.points){
    const x=p%w,y=Math.floor(p/w);
    if(x+left<old.x-2||x+left>old.x+old.width+2||y+top<old.y-2||y+top>old.y+old.height+2)extra++;
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
      const xx=x+dx,yy=y+dy;if(dx*dx+dy*dy>5||xx<0||xx>=w||yy<0||yy>=h)continue;
      mask[yy*w+xx]=1;l=Math.min(l,xx);r=Math.max(r,xx);t=Math.min(t,yy);b=Math.max(b,yy);
    }
  }
  if(extra<Math.max(12,line*.65))return null;
  const local={x:l,y:t,width:r-l+1,height:b-t+1},full={...local,x:left+l,y:top+t};
  const padY=Math.ceil(line*.3), padX=Math.ceil(line*.12);
  const x=Math.max(0,full.x-padX),y=Math.max(0,full.y-padY);
  const layout={x,y,width:Math.min(art.naturalWidth,full.x+full.width+padX)-x,
    height:Math.min(art.naturalHeight,full.y+full.height+padY)-y};
  if(occupied(others,layout,full))return null;
  const patch=restoreMasked(ctx,pixels,mask,local,true);
  return patch?{ink:full,layout,patch,light:closed.light,lineHeight:line}:null;
}

// 원화에서 검수한 같은 면의 행·열을 글자 마스크 안으로만 연장한다.
function restoreReviewedSurfaces(
  output: ImageData, source: ImageData, mask: Uint8Array, box: Box,
  surfaces: NonNullable<WebtoonRegion["reviewedSurfaces"]>,
) {
  if (surfaces.length > 16) return false;
  const {width, height} = output;
  for (const {axis, sample, outline, feather = 0} of surfaces) {
    if ((axis !== "row" && axis !== "column") || !Number.isInteger(sample) ||
        sample < 0 || sample >= (axis === "row" ? width : height) ||
        !Number.isFinite(feather) || feather < 0 || feather > 16 || outline.length < 3 || outline.length > 64 ||
        !outline.every(([x,y]) => Number.isFinite(x) && x >= 0 && x <= width &&
          Number.isFinite(y) && y >= 0 && y <= height)) return false;
    for (let y = 0; y < height; y++) {
      const intersections: number[] = [];
      for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
        const [ax, ay] = outline[i], [bx, by] = outline[j];
        if ((ay <= y + .5) !== (by <= y + .5)) {
          intersections.push(ax + (bx - ax) * (y + .5 - ay) / (by - ay));
        }
      }
      intersections.sort((a,b) => a-b);
      for (let i = 0; i + 1 < intersections.length; i += 2) {
        const right = Math.ceil(intersections[i + 1] - .5);
        for (let x = Math.ceil(intersections[i] - .5); x < right; x++) {
          const target = (box.y + y) * source.width + box.x + x;
          const donor = axis === "row" ? target - x + sample : target + (sample - y) * source.width;
          if (!mask[target] || mask[donor]) continue;
          const index = (y * width + x) * 4;
          if (!feather) {
            output.data.set(source.data.subarray(donor * 4, donor * 4 + 4), index);
            continue;
          }
          // 가려진 면이 시작되는 부근은 기존 복원 결과와 짧게 연결한다.
          let distance = feather;
          for (let k = 0, j = outline.length - 1; k < outline.length; j = k++) {
            const [ax,ay] = outline[j], [bx,by] = outline[k], dx=bx-ax, dy=by-ay;
            const vx=x+.5-ax, vy=y+.5-ay;
            const position=bounds((vx*dx+vy*dy)/(dx*dx+dy*dy || 1),0,1);
            distance=Math.min(distance,Math.hypot(vx-position*dx,vy-position*dy));
          }
          const weight=distance/feather;
          for(let c=0;c<3;c++)output.data[index+c]+=(source.data[donor*4+c]-output.data[index+c])*weight;
        }
      }
    }
  }
  return true;
}

function reviewedStrokePatch(art:HTMLImageElement, box:Box, spans:[number,number][], surfaces?:WebtoonRegion["reviewedSurfaces"]) {
  const left=Math.max(0,box.x-12),top=Math.max(0,box.y-12);
  const w=Math.min(art.naturalWidth,box.x+box.width+12)-left,h=Math.min(art.naturalHeight,box.y+box.height+12)-top;
  if(!spans.length || spans.length>50000 || w*h>1_000_000)return null;
  const canvas=document.createElement('canvas'); canvas.width=w;canvas.height=h;
  const ctx=context(canvas);ctx.drawImage(art,left,top,w,h,0,0,w,h);
  const pixels=ctx.getImageData(0,0,w,h),mask=new Uint8Array(w*h);
  const local={x:box.x-left,y:box.y-top,width:box.width,height:box.height};
  let previous=-1;
  for(const [begin,length] of spans){
    if(!Number.isInteger(begin)||!Number.isInteger(length)||begin<previous||length<1||begin<0||
      begin+length>box.width*box.height||begin%box.width+length>box.width)return null;
    previous=begin+length;
    const row=Math.floor(begin/box.width),col=begin%box.width;
    const start=(row+local.y)*w+col+local.x;
    mask.fill(1,start,start+length);
  }
  const patch=restoreMasked(ctx,pixels,mask,local,true);
  if(!patch)return null;
  const patchCtx=context(patch), cropped=patchCtx.getImageData(0,0,box.width,box.height);
  if(surfaces && !restoreReviewedSurfaces(cropped,pixels,mask,local,surfaces))return null;
  let inkContrast=0;
  for(let y=0;y<box.height;y++)for(let x=0;x<box.width;x++){
    const source=(y+local.y)*w+x+local.x,target=(y*box.width+x)*4;
    if(!mask[source])cropped.data[target+3]=0;
    else for(let c=0;c<3;c++)inkContrast+=cropped.data[target+c]-pixels.data[source*4+c];
  }
  patchCtx.putImageData(cropped,0,0);
  return {patch,dark:inkContrast>=0};
}

async function prepare(image: OpenImage, result: WebtoonResult, locale: Locale): Promise<LetteredBook> {
  const art = new Image();
  art.src = image.url;
  await art.decode();
  const width = art.naturalWidth, height = art.naturalHeight;
  if (width !== result.width || height !== result.height) throw new Error("원본 크기와 번역 좌표가 일치하지 않아요.");
  const ctx = context(document.createElement("canvas"));
  const hints = new Map<string, string>();
  const placed: PlacedRegion[] = result.regions.map(region => {
    const x = bounds(Math.floor(region.box.x), 0, width - 1), y = bounds(Math.floor(region.box.y), 0, height - 1);
    const guess = { x, y, width: bounds(Math.ceil(region.box.width), 1, width - x), height: bounds(Math.ceil(region.box.height), 1, height - y) };
    const manual = region.manualPlacement ?? Boolean(region.reviewed);
    const uncertain = region.needsPlacement ?? region.reason.includes("원문을 덮는 식자 위치를 확인하세요.");
    const needsReview = () => {
      hints.set(region.id, "원문 위치를 확인하고 식자 영역을 조정하세요.");
      return { region, ink: guess, box: guess, patch: null, text: null, color: "" };
    };
    if (!region.target.trim()) {
      hints.set(region.id, "번역문을 입력하세요.");
      return { region, ink: guess, box: guess, patch: null, text: null, color: "" };
    }
    if (uncertain && !manual) return needsReview();
    if(manual && region.reviewedStrokes) {
      const layout=region.reviewedPaper ? reviewedLayout(guess,region.reviewedPaper) : guess;
      if(!layout)return needsReview();
      const effect=reviewedStrokePatch(art,guess,region.reviewedStrokes,region.reviewedSurfaces);
      const text=fit(ctx,region,layout,width,locale,false,true);
      if(!effect||!text)return needsReview();
      return {region,box:layout,ink:guess,patch:effect.patch,partialPatch:true,text,color:effect.dark?'#17191b':'#fff',
        angle:region.reviewedPaper?.angle,outline:region.reviewedPaper && region.kind!=='sfx' ? undefined : effect.dark?'#fff':'#17191b'};
    }
    if(manual && region.reviewedPaper) {
      const paper=reviewedPaperPatch(art,guess,region.reviewedPaper);
      if(!paper)return needsReview();
      const text=fit(ctx,region,paper.layout,width,locale,true);
      if(!text)return needsReview();
      return {region,box:paper.layout,ink:guess,patch:paper.patch,partialPatch:true,text,
        angle:region.reviewedPaper.angle,color:region.reviewedPaper.lightInk || paper.light<(region.reviewedPaper.mixedInk?142:65)?'#ffffff':'#17191b'};
    }
    const sign = region.kind === "sign";
    // 수동으로 고른 상자에서도 실제 효과음 획이 확인되면 그 획만 지운다.
    const effect = region.kind === "sfx" || (sign && !manual) ? cleanMaskedLettering(art,guess,region.source,sign) : null;
    if (sign && !effect && !manual) return needsReview();
    // 위치가 불확실한 초안은 실제 원문 획과 겹칠 때만 충돌로 처리한다. 별도로 판독한 실물 후보는 보호한다.
    const others=result.regions.filter(other=>other!==region && !other.ignored).map(other=>({...other.box,
      tentative:Boolean(other.needsPlacement && !other.manualPlacement && !other.reviewed && !other.candidateOnly)}));
    const prose = region.kind !== "sfx" && !sign;
    // 점 세 개를 한글 세 글자 폭으로 계산하면 짧은 감탄사도 잘린 문장처럼 보인다.
    const sourceLength=prose && !region.source.includes("\n") && /\p{Script=Hangul}/u.test(region.source)
      ? Array.from(region.source.replace(/\s+/gu,"")).reduce((width, ch) => width + (/[.,!?'"·]/u.test(ch) ? .35 : 1), 0) : 0;
    const partialLine=sourceLength>=4 && guess.width<guess.height*sourceLength*.55 &&
      (region.kind==="narration" || guess.width<guess.height*2.5) ? sourceLength : 0;
    const closed = prose && (!manual || sourceLength > 0)
      ? speechInterior(art,guess,others,region.kind==="narration",region.kind==="label",partialLine,sourceLength) : null;
    if (closed==="incomplete") {
      const mark=needsReview();
      hints.set(region.id,"인식한 원문보다 상자 안의 글씨가 더 길어요. 원문 전체와 식자 영역을 확인하세요.");
      return mark;
    }
    if (manual && partialLine && closed && closed.ink.width > guess.width * 1.7) return needsReview();
    const balloon = region.kind === "narration" || region.kind === "speech";
    // 수동으로 고른 영역 안에 말풍선 활자가 있으면 지울 때도 그 획과 바탕만 사용한다.
    const insideSelected=closed && closed.ink.x>=guess.x-3 && closed.ink.y>=guess.y-3 &&
      closed.ink.x+closed.ink.width<=guess.x+guess.width+3 && closed.ink.y+closed.ink.height<=guess.y+guess.height+3;
    const extended=!manual && balloon && closed ? extendSplitBalloon(art,guess,closed,others) : null;
    const interior=manual ? (insideSelected ? closed : null) : extended ?? closed ?? (balloon && !partialLine ? openBalloon(art,guess,others) : null);
    if (region.kind==="narration" && partialLine && !interior && !manual) return needsReview();
    const ink = effect?.ink ?? interior?.ink ?? guess;
    const box = manual ? guess : interior?.layout ?? ink;
    const selected=manual && balloon && !interior && !effect ? selectedBalloonPatch(art,guess) : null;
    const patch = effect ? { canvas: effect.patch, light: effect.darkInk ? 255 : 0, textured:false, hasInk:true } :
      interior ? { canvas: interior.patch, light: interior.light, textured: false, hasInk: true } :
      selected ?? cleanPatch(art, ink, region.kind === "sfx" && !manual);
    if (!manual && !interior && (!patch.hasInk || patch.textured)) return needsReview();
    const fitBox = effect?.angle === undefined ? box : { ...box, width:Math.hypot(box.width,box.height)*.83,
      height:Math.min(box.width,box.height)*.38 };
    const lineHeight="lineHeight" in patch && typeof patch.lineHeight==="number" ? patch.lineHeight : undefined;
    const measuredText = !manual && !interior && patch.hasInk && !patch.textured && lineHeight!==undefined &&
      (region.kind === "label" || (region.kind === "speech" && lineHeight >= 8 && ink.height >= 2.4 * lineHeight));
    const text = fit(ctx, region, fitBox, width, locale, Boolean(interior), Boolean(effect) && !sign && !manual,
      measuredText ? lineHeight : balloon ? interior?.lineHeight : undefined);
    const hint = [!text ? "번역문이 들어가지 않아요. 문구나 식자 영역을 조정하세요." : "",
      text && effect && !sign ? "원래 효과음 획을 주변 그림색으로 복원했어요. 겹쳐 있던 그림을 확인하세요." : "",
      patch.textured ? "배경이 복잡해 글자를 지운 자리를 확인하세요." : ""].filter(Boolean).join(" ");
    if (hint) hints.set(region.id, hint);
    const color = patch.light > 142 ? "#17191b" : "#ffffff";
    return { region, box, ink, patch: text ? patch.canvas : null, partialPatch:Boolean(selected), text, color,
      angle:effect?.angle, outline: effect && !sign ? (effect.darkInk ? "#ffffff" : "#17191b") : undefined };
  });
  const tileHeight = Math.max(1, Math.min(2048, Math.floor(2000000 / width)));
  const rows: LetteredRow[] = [];
  for (let top = 0; top < height;) {
    let end = Math.min(top + tileHeight, height);
    const crossing = placed.filter(({ box }) => box.y > top && box.y < end && box.y + box.height > end);
    if (crossing.length) end = Math.min(...crossing.map(({ box }) => box.y));
    const marks = placed.filter(({ box }) => box.y < end && box.y + box.height > top);
    // 번역문과 원문 획의 위치가 다르면 서로 다른 타일에서 복원해야 할 수 있다.
    const patches = placed.filter(({ ink, patch }) => patch && ink.y < end && ink.y + ink.height > top);
    const artPart: ArtPart = { kind: "art", top, height: end - top, marks, patches };
    rows.push({ art: artPart, parts: [artPart] });
    top = end;
  }
  return { art, width, height, rows, hints, unplaced:new Set(placed.filter(mark=>!mark.text).map(mark=>mark.region.id)) };
}

const books = new WeakMap<WebtoonResult, { url: string; locale: Locale; book: Promise<LetteredBook> }>();
export function prepareLettering(image: OpenImage, result: WebtoonResult, locale: Locale) {
  const cached = books.get(result);
  if (cached && cached.url === image.url && cached.locale === locale) return cached.book;
  const book = prepare(image, result, locale).catch(error => {
    if (books.get(result)?.book === book) books.delete(result);
    throw error;
  });
  books.set(result, { url: image.url, locale, book });
  return book;
}

export function paintPart(canvas: HTMLCanvasElement, book: LetteredBook, part: PaintedPart, source = false, width = book.width) {
  canvas.width = width;
  canvas.height = Math.max(1, Math.round(part.height * width / book.width));
  const ctx = context(canvas);
  ctx.scale(canvas.width / book.width, canvas.height / part.height);
  ctx.drawImage(book.art, 0, part.top, book.width, part.height, 0, 0, book.width, part.height);
  if (source) return;
  // 겹치는 복원 영역이 앞서 쓴 번역문까지 덮지 않도록, 복원 후 식자를 한 번에 그린다.
  for (const { ink, patch, partialPatch } of part.patches) {
    if (!patch) continue;
    if (!partialPatch) ctx.clearRect(ink.x, ink.y - part.top, ink.width, ink.height);
    ctx.drawImage(patch, ink.x, ink.y - part.top, ink.width, ink.height);
  }
  for (const { box, text, color, outline, angle } of part.marks) {
      if (text && angle !== undefined) {
        ctx.save();
        ctx.translate(box.x+box.width/2,box.y+box.height/2-part.top);
        ctx.rotate(angle);
        drawText(ctx,text,{...box,x:-box.width/2,y:-box.height/2},color,outline);
        ctx.restore();
      } else if (text) drawText(ctx, text, { ...box, y: box.y - part.top }, color, outline);
  }
}

const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  let value = i;
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value >>> 0;
});
function pngChunk(name: string, data: Uint8Array<ArrayBuffer>) {
  const header = new Uint8Array(8), tail = new Uint8Array(4);
  new DataView(header.buffer).setUint32(0, data.length);
  header.set(new TextEncoder().encode(name), 4);
  let crc = 0xffffffff;
  for (const bytes of [header.subarray(4), data]) for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  new DataView(tail.buffer).setUint32(0, (~crc) >>> 0);
  return [header, data, tail];
}

// 여러 세로 구간을 PNG 스캔라인으로 이어 붙이면 한 캔버스의 최대 높이에 걸리지 않는다.
async function encodeBook(book: LetteredBook) {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, book.width); view.setUint32(4, book.height);
  header[8] = 8; header[9] = 6;
  const deflate = new CompressionStream("deflate");
  const writer = deflate.writable.getWriter();
  const compressed = new Response(deflate.readable).arrayBuffer();
  const canvas = document.createElement("canvas");
  const ctx = context(canvas);
  try {
    for (const { art:part } of book.rows) {
      paintPart(canvas, book, part);
      const stride = book.width * 4;
      for (let y = 0; y < part.height; y += 64) {
        const height = Math.min(64, part.height - y);
        const pixels = ctx.getImageData(0, y, book.width, height).data;
        const scanlines = new Uint8Array((stride + 1) * height);
        for (let line = 0; line < height; line++) scanlines.set(pixels.subarray(line * stride, (line + 1) * stride), line * (stride + 1) + 1);
        await writer.write(scanlines);
      }
    }
    await writer.close();
  } catch (error) {
    await writer.abort(error).catch(() => { });
    await compressed.catch(() => { });
    throw error;
  } finally { canvas.width = canvas.height = 0; }
  const body = new Uint8Array(await compressed);
  return new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), ...pngChunk("IHDR", header), ...pngChunk("IDAT", body), ...pngChunk("IEND", new Uint8Array())], { type: "image/png" });
}

export async function downloadTranslated(image: OpenImage, result: WebtoonResult, locale: Locale) {
  const book = await prepareLettering(image, result, locale);
  const blob = await encodeBook(book);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = image.name.replace(/\.[^.]+$/u, "") + "-" + locale + ".png";
  document.body.appendChild(link);
  link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}
