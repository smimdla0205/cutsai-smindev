import type { WebtoonRegion } from '../webtoon';
import { extendPlainLettering, findOutlinedLettering } from '../outlined-lettering';

type Box = WebtoonRegion['box'];
type Mark = { left: number; top: number; right: number; bottom: number; ink: number };
type Image = { pixels: Buffer; width: number; height: number };
type Guess = Pick<WebtoonRegion, 'source' | 'box'>;

function channelMedian(values: number[]) {
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)];
}

function background(image: Image, points: number[]) {
  const rgb = [0, 1, 2].map(channel => channelMedian(points.map(p => image.pixels[p + channel])));
  const similar = points.filter(p => rgb.every((channel, i) => Math.abs(channel - image.pixels[p + i]) <= 30)).length;
  return { rgb, uniform: similar / points.length };
}

function marks(mask: Uint8Array, w: number, h: number, glyph: number): Mark[] {
  const queue = new Uint32Array(mask.length);
  const parts: Mark[] = [];
  for (let pos = 0; pos < mask.length; pos++) {
    if (!mask[pos]) continue;
    let head = 0, tail = 1;
    let left = w, top = h, right = 0, bottom = 0;
    queue[0] = pos;
    mask[pos] = 0;
    while (head < tail) {
      const pixel = queue[head++];
      const y = Math.floor(pixel / w);
      const x = pixel - y * w;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
      for (let row = Math.max(0, y - 1); row <= Math.min(h - 1, y + 1); row++) {
        for (let col = Math.max(0, x - 1); col <= Math.min(w - 1, x + 1); col++) {
          const next = row * w + col;
          if (mask[next]) { mask[next] = 0; queue[tail++] = next; }
        }
      }
    }
    const width = right - left + 1, height = bottom - top + 1;
    // 탐색 창 끝에서 잘린 외곽선과 글자보다 큰 그림의 윤곽은 제외한다.
    if (left === 0 || top === 0 || right === w - 1 || bottom === h - 1 || tail < 2 ||
        width > glyph * 2.4 || height > glyph * 1.9 || tail < width * height * 0.08) continue;
    parts.push({ left, right, top, bottom, ink: tail });
    if (parts.length > 400) return [];
  }
  return parts;
}

function groups(parts: Mark[], glyph: number, rowGap = 0.27) {
  const labels = parts.map((_, i) => i);
  function root(i: number) {
    while (labels[i] !== i) { labels[i] = labels[labels[i]]; i = labels[i]; }
    return i;
  }
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      const a = parts[i], b = parts[j];
      const dx = Math.max(a.left - b.right, b.left - a.right, 0);
      const dy = Math.max(a.top - b.bottom, b.top - a.bottom, 0);
      if (dx <= glyph * 0.55 && dy <= glyph * rowGap) labels[root(j)] = root(i);
    }
  }
  const clusters = new Map<number, Mark>();
  parts.forEach((part, i) => {
    const id = root(i);
    const prev = clusters.get(id);
    clusters.set(id, prev ? {
      left: Math.min(prev.left, part.left), top: Math.min(prev.top, part.top),
      right: Math.max(prev.right, part.right), bottom: Math.max(prev.bottom, part.bottom), ink: prev.ink + part.ink,
    } : { ...part });
  });
  return clusters.values();
}

function hasQuietBorder(image: Image, box: Box, pad: number) {
  const offsets: number[] = [];
  function sample(x: number, y: number) {
    if (x >= 0 && y >= 0 && x < image.width && y < image.height) offsets.push((Math.floor(y) * image.width + Math.floor(x)) * 3);
  }
  for (let i = 0; i <= 20; i++) {
    const x = box.x + box.width * i / 20, y = box.y + box.height * i / 20;
    sample(x, box.y - pad); sample(x, box.y + box.height + pad);
    sample(box.x - pad, y); sample(box.x + box.width + pad, y);
  }
  return offsets.length > 20 && background(image, offsets).uniform >= 0.78;
}

function findInkGroup(image: Image, region: Guess): Box | null | undefined {
  const { box, source } = region;
  // 문단을 나눈 모델 출력은 일부 행만 찾아 원래 박스를 축소하지 않는다.
  if (/[\r\n]/u.test(source.trim())) return null;
  const letters = Math.max(1, Array.from(source.replace(/\s/g, '')).length);
  const glyph = Math.max(6, Math.sqrt(box.width * box.height / letters));
  const xPad = Math.max(glyph * 2.6, box.width * 0.30);
  const yPad = Math.max(glyph * 1.7, box.height * 0.4);
  const left = Math.max(0, Math.floor(box.x - xPad)), top = Math.max(0, Math.floor(box.y - yPad));
  const right = Math.min(image.width, Math.ceil(box.x + box.width + xPad));
  const bottom = Math.min(image.height, Math.ceil(box.y + box.height + yPad));
  const step = Math.max(1, Math.ceil(Math.sqrt((right - left) * (bottom - top) / 150_000)));
  const w = Math.ceil((right - left) / step), h = Math.ceil((bottom - top) / step);
  const offsets: number[] = [];
  for (let y = 0; y < h; y += Math.max(1, Math.floor(h / 16))) {
    for (let x = 0; x < w; x += Math.max(1, Math.floor(w / 16))) {
      offsets.push(((top + y * step) * image.width + left + x * step) * 3);
    }
  }
  const { rgb, uniform } = background(image, offsets);
  if (uniform < 0.68 || glyph / step < 4) return null;
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let p = ((top + y * step) * image.width + left) * 3;
    for (let x = 0; x < w; x++, p += step * 3) {
      const distance = (Math.abs(rgb[0] - image.pixels[p]) + Math.abs(rgb[1] - image.pixels[p + 1]) + Math.abs(rgb[2] - image.pixels[p + 2])) / 3;
      if (distance >= 65) mask[y * w + x] = 1;
    }
  }
  const candidates: { box: Box; score: number }[] = [];
  const nearbyMarks: Box[] = [];
  for (const group of groups(marks(mask, w, h, glyph / step), glyph / step)) {
    const candidate = { x: left + group.left * step, y: top + group.top * step,
      width: (group.right - group.left + 1) * step, height: (group.bottom - group.top + 1) * step };
    const density = group.ink * step * step / (candidate.width * candidate.height);
    const cx = candidate.x + candidate.width / 2, cy = candidate.y + candidate.height / 2;
    if (cx >= box.x && cx <= box.x + box.width && cy >= box.y && cy <= box.y + box.height &&
        density >= 0.10 && density <= 0.83 && Math.min(candidate.width, candidate.height) >= Math.max(3 * step, glyph * 0.15)) {
      nearbyMarks.push(candidate);
    }
    if (density < 0.10 || density > 0.83 || candidate.width < box.width * 0.18 ||
        candidate.height < box.height * 0.17 || candidate.width > box.width * 2.8 || candidate.height > box.height * 2.5) continue;
    const dx = (candidate.x + candidate.width / 2 - box.x - box.width / 2) / Math.max(box.width, glyph);
    const dy = (candidate.y + candidate.height / 2 - box.y - box.height / 2) / Math.max(box.height, glyph);
    const score = Math.hypot(dx, dy);
    if (score > 1.7 || !hasQuietBorder(image, candidate, step * 3)) continue;
    candidates.push({ box: candidate, score });
  }
  candidates.sort((a, b) => a.score - b.score);
  if (!candidates.length) return undefined;
  if (candidates[1] && candidates[1].score - candidates[0].score < 0.35) return null;
  const best = candidates[0].box;
  // 한 글자뿐인 둘째 줄은 단독 후보의 너비 기준에 못 미쳐도 지우지 않는다.
  if (nearbyMarks.some(other => {
    const overlapX = Math.min(other.x + other.width, best.x + best.width) - Math.max(other.x, best.x);
    const gapY = Math.max(other.y - best.y - best.height, best.y - other.y - other.height);
    return gapY >= 0 && gapY < 2 * glyph && overlapX >= 0.3 * Math.min(best.width, other.width);
  })) return null;
  const padding = step + Math.max(2, Math.round(Math.min(best.height, glyph) * 0.08));
  const x = Math.max(0, best.x - padding), y = Math.max(0, best.y - padding);
  return { x, y, width: Math.min(image.width, best.x + best.width + padding) - x,
    height: Math.min(image.height, best.y + best.height + padding) - y };
}

function expandedBox(image: Image, rect: Box, pad: number) {
  const x = Math.max(0, rect.x - pad), y = Math.max(0, rect.y - pad);
  return { x, y, width: Math.min(image.width, rect.x + rect.width + pad) - x,
    height: Math.min(image.height, rect.y + rect.height + pad) - y };
}

export function refineLettering(image: Image, region: Guess): Box | null {
  const count = Math.max(1, Array.from(region.source.replace(/\s/g, '')).length);
  let first = findInkGroup(image, region);
  if (first === undefined) {
    // 근거가 서로 충돌하는 경우에는 재탐색하지 않는다. 후보가 하나도 없을 때만 범위를 넓힌다.
    const pad = Math.ceil(Math.max(region.box.height, region.box.width / count) * 0.4);
    first = findInkGroup(image, { source: region.source, box: expandedBox(image, region.box, pad) });
  }
  if (!first) return null;
  // 좁거나 치우친 모델 박스에서는 탐색 창 끝의 받침·구두점이 별도 성분이 된다.
  // 실제 잉크를 중심으로 재측정하고 기존 획을 전부 포함하는 확장만 허용한다.
  let current = first;
  for (let pass = 0; pass < 2; pass++) {
    const glyph = Math.max(current.height, current.width / count);
    const pad = Math.ceil(glyph * 0.32);
    const full = findInkGroup(image, { source: region.source, box: expandedBox(image, current, pad) });
    if (!full) break;
    const tolerance = Math.max(2, Math.round(glyph * 0.05));
    if (full.x > current.x + tolerance || full.y > current.y + tolerance ||
        full.x + full.width < current.x + current.width - tolerance ||
        full.y + full.height < current.y + current.height - tolerance) break;
    if (full.width <= current.width + tolerance && full.height <= current.height + tolerance) break;
    current = full;
  }
  return current;
}

// 좌표 검증은 GPT가 읽은 문구의 주변에서만 수행한다. 원화를 지울 사각형의 테두리가
// 단색인지, 내부 획이 같은 극성인지, 보이는 행 길이가 원문에 맞는지 함께 검사한다.
function inspectText(image: Image, box: Box, darkInk: boolean, source: string) {
  const border: number[] = [];
  const collect = (x: number, y: number) => {
    if (x >= 0 && x < image.width && y >= 0 && y < image.height) border.push((y * image.width + x) * 3);
  };
  for (let i = 0; i <= 24; i++) {
    const x = box.x + Math.floor((box.width - 1) * i / 24);
    const y = box.y + Math.floor((box.height - 1) * i / 24);
    collect(x, box.y - 3); collect(x, box.y + box.height + 2);
    collect(box.x - 3, y); collect(box.x + box.width + 2, y);
  }
  if (border.length < 40) return false;
  const { rgb, uniform } = background(image, border);
  if (uniform < .92 || (darkInk ? Math.min(...rgb) < 168 : Math.max(...rgb) > 92)) return false;
  const step = Math.max(1, Math.ceil(Math.sqrt(box.width * box.height / 15_000)));
  const rows: { width: number; height: number }[] = [];
  let total = 0, paper = 0, ink = 0, strongInk = 0, otherColor = 0, gap = Infinity;
  const length = Array.from(source.replace(/\s/gu, '')).length;
  const glyph = Math.sqrt(box.width * box.height / Math.max(1, length));
  for (let y = 0; y < box.height; y += step) {
    let min = box.width, max = -1;
    for (let x = 0; x < box.width; x += step) {
      const p = ((box.y + y) * image.width + box.x + x) * 3;
      const dr = rgb[0] - image.pixels[p], dg = rgb[1] - image.pixels[p + 1], db = rgb[2] - image.pixels[p + 2];
      total++;
      if (Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db)) <= 28) { paper++; continue; }
      if (Math.max(dr, dg, db) - Math.min(dr, dg, db) > 50) otherColor++;
      const contrast = (darkInk ? 1 : -1) * (dr + dg + db) / 3;
      if (contrast > 145) strongInk++;
      if (contrast > 64) { ink++; min = Math.min(min, x); max = x; }
    }
    if (max < min) { gap += step; continue; }
    if (gap > Math.max(2, glyph * .13)) rows.push({ width: 0, height: 0 });
    const line = rows[rows.length - 1];
    line.width = Math.max(line.width, max - min + step);
    line.height += step + (Number.isFinite(gap) && gap <= glyph * .13 ? gap : 0);
    gap = 0;
  }
  if (paper / total < .4 || otherColor / total > .07 || !rows.length) return false;
  const units = Array.from(source.trim()).reduce((sum, c) => sum +
    (/\s/u.test(c) ? .24 : /[\p{P}\p{S}]/u.test(c) ? .42 : /[A-Za-z0-9]/u.test(c) ? .65 : 1), 0);
  if (!/[\p{L}\p{N}]/u.test(source)) return box.width >= 2 * box.height && length >= 2;
  if (ink / total < .12 || strongInk / total < .08) return false;
  const measured = rows.reduce((sum, row) => sum + row.width / Math.max(row.height, glyph * .55), 0);
  return measured >= units * .62 && measured <= units * 1.9;
}

function flatLettering(image: Image, region: Guess, wholeCell = false): Box | null {
  const { box, source } = region;
  const count = Math.max(1, Array.from(source.replace(/\s/gu, '')).length);
  const window = expandedBox(image, box, Math.ceil(Math.min(image.width * .12,
    Math.max(16, Math.sqrt(box.width * box.height / count) * 1.75))));
  const step = Math.max(1, Math.ceil(Math.sqrt(window.width * window.height / 180_000)));
  const w = Math.ceil(window.width / step), h = Math.ceil(window.height / step);
  const typical = Math.min(image.width * .10, Math.max(8, Math.sqrt(box.width * box.height / count)));
  const scales = [...new Set([Math.max(6, image.width * .032), typical].map(v => Math.max(3, Math.round(v / step))))];
  const candidates: { box: Box; score: number }[] = [];
  for (const darkInk of [true, false]) {
    const mask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      let p = ((window.y + y * step) * image.width + window.x) * 3;
      for (let x = 0; x < w; x++, p += step * 3) {
        const light = (image.pixels[p] + image.pixels[p + 1] + image.pixels[p + 2]) / 3;
        mask[y * w + x] = Number(darkInk ? light < 150 : light > 160);
      }
    }
    for (const scale of scales) {
      const pieces = marks(mask.slice(), w, h, scale);
      const blocks = [...groups(pieces, scale, .58)];
      for (const block of blocks) {
        const candidate = { x: window.x + block.left * step, y: window.y + block.top * step,
          width: (block.right - block.left + 1) * step, height: (block.bottom - block.top + 1) * step };
        const cx = candidate.x + candidate.width / 2, cy = candidate.y + candidate.height / 2;
        if (cx < box.x || cx > box.x + box.width || cy < box.y || cy > box.y + box.height ||
            candidate.width < 3 || candidate.height < 2 || block.ink < 4) continue;
        // 같은 문구의 짧은 마지막 줄이 떨어져 있으면 긴 한 줄만 확정하지 않는다.
        const separatedLine = blocks.some(other => {
          if (other === block || other.ink < scale * .5) return false;
          const y = window.y + (other.top + other.bottom) * step / 2;
          const overlap = Math.min(other.right, block.right) - Math.max(other.left, block.left);
          const gap = Math.max(other.top - block.bottom, block.top - other.bottom);
          return y > box.y && y < box.y + box.height && overlap > .45 * Math.min(other.right - other.left, block.right - block.left) &&
            gap > 0 && gap < scale * 1.9;
        });
        if (separatedLine || !inspectText(image, candidate, darkInk, source)) continue;
        const score = Math.hypot((cx - box.x - box.width / 2) / Math.max(box.width, scale * step),
          (cy - box.y - box.height / 2) / Math.max(box.height, scale * step));
        if (!candidates.some(c => c.box.x === candidate.x && c.box.y === candidate.y &&
            c.box.width === candidate.width && c.box.height === candidate.height)) candidates.push({ box: candidate, score });
      }
    }
  }
  candidates.sort((a, b) => a.score - b.score);
  const closest = candidates[0];
  // 탐색 배율에 따라 행 앞뒤 글자가 빠질 수 있다. 같은 행을 포함하는 더 완전한 후보를 쓴다.
  const sharesLines = (a: Box, b: Box) => Math.abs(a.y - b.y) <= 4 * step &&
    Math.abs(a.height - b.height) <= 4 * step && Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) >=
      .95 * Math.min(a.width, b.width) && Math.min(a.width, b.width) >= .65 * Math.max(a.width, b.width);
  const best = closest && candidates.filter(c => sharesLines(c.box, closest.box)).sort((a, b) => b.box.width - a.box.width)[0];
  if (best) {
    if (candidates.some(other => !sharesLines(other.box, best.box) && (wholeCell || other.score - closest.score < .16) &&
      (Math.abs(other.box.x - best.box.x) > 4 * step || Math.abs(other.box.y - best.box.y) > 4 * step ||
        Math.abs(other.box.width - best.box.width) > 6 * step || Math.abs(other.box.height - best.box.height) > 6 * step))) return null;
    return expandedBox(image, best.box, 2 + step);
  }
  if (wholeCell) return null;
  const adjusted = refineLettering(image, region);
  return adjusted && (inspectText(image, adjusted, true, source) || inspectText(image, adjusted, false, source)) ? adjusted : null;
}

function cropPixels(image: Image, box: Box) {
  const data = Buffer.allocUnsafe(box.width * box.height * 3);
  for (let row = 0; row < box.height; row++) {
    const from = ((box.y + row) * image.width + box.x) * 3;
    image.pixels.copy(data, row * box.width * 3, from, from + box.width * 3);
  }
  return data;
}

function outlinedBox(image: Image, box: Box, source: string): Box | null {
  if (box.width * box.height > 1_000_000) return null;
  const pixels = cropPixels(image, box);
  const found = findOutlinedLettering(pixels, box.width, box.height, 3, source);
  const ink = found && extendPlainLettering(pixels, box.width, box.height, 3, found)?.box;
  if (!ink || ink.x < 4 || ink.y < 4 || ink.x + ink.width > box.width - 4 || ink.y + ink.height > box.height - 4) return null;
  return { ...ink, x: box.x + ink.x, y: box.y + ink.y };
}

// 잘린 획 하나에 모델 좌표가 붙어도, 겹치는 창에서 재현되는 가장 완전한 글씨 묶음을 찾는다.
// 이 단계의 후보는 확대 재판독이 일치한 후에만 식자에 사용한다.
export function outlinedEffectNear(image: Image, rough: Box, source: string, fromCrop: boolean): Box | null {
  const span = Math.max(rough.width, rough.height, image.width * .075);
  if (span > image.width * .55 || !source.trim()) return null;
  const cx = rough.x + rough.width / 2, cy = rough.y + rough.height / 2;
  const options: Box[] = [];
  const visited = new Set<string>();
  const scan = (width: number, height: number, centerX: number, centerY: number) => {
    width = Math.min(image.width, Math.round(width));
    height = Math.min(image.height, Math.round(height));
    const x = Math.max(0, Math.min(image.width - width, Math.round(centerX - width / 2)));
    const y = Math.max(0, Math.min(image.height - height, Math.round(centerY - height / 2)));
    const key = [x, y, width, height].join(',');
    if (visited.has(key)) return;
    visited.add(key);
    const ink = outlinedBox(image, { x, y, width, height }, source);
    if (!ink || ink.width < 8 || ink.height < 8) return;
    const gapX = Math.max(rough.x - ink.x - ink.width, ink.x - rough.x - rough.width, 0);
    const gapY = Math.max(rough.y - ink.y - ink.height, ink.y - rough.y - rough.height, 0);
    // 장면 모델의 가는 추정 상자는 효과음의 첫 획 밖에 놓이기도 한다. 실제 확대 크롭의 기준은 유지한다.
    if (Math.hypot(gapX, gapY) <= span * (fromCrop ? .45 : .8)) options.push(ink);
  };
  if (fromCrop) {
    for (const padding of [.08, .15, .28]) {
      for (const shift of [-.2, 0, .2]) {
        scan(rough.width + 2 * span * padding, rough.height + 2 * span * padding, cx + shift * rough.width, cy);
      }
    }
  } else {
    for (const scale of [2.8, 3.15, 3.3]) {
      for (const dx of [-.5, 0, .5]) for (const dy of [-1.4, 0, 1.4]) {
        scan(span * scale, span * scale * 1.3, cx + dx * span, cy + dy * span);
      }
    }
  }
  const contains = (outer: Box, inner: Box) => inner.x >= outer.x - 5 && inner.y >= outer.y - 5 &&
    inner.x + inner.width <= outer.x + outer.width + 5 && inner.y + inner.height <= outer.y + outer.height + 5;
  const complete = () => {
    const ranked = options.sort((a, b) => b.width * b.height - a.width * a.height);
    return ranked.find(box => ranked.every(other => contains(box, other)) &&
      ranked.filter(other => contains(other, box)).length >= 2) ?? null;
  };
  const first = complete();
  if (first || fromCrop) return first;
  // 좁은 첫 획이 모서리에 잡혔으면 좌우 대각선도 살핀다. 다른 묶음이 경쟁하면 보류한다.
  for (const scale of [3.1, 3.6]) for (const dx of [-1.5, 1.5]) for (const dy of [-1.5, 0, 1.5]) {
    scan(span * scale, span * scale * 1.3, cx + dx * span, cy + dy * span);
  }
  return complete();
}

function repeatedOutlines(image: Image, cell: Box, source: string) {
  // 셀 경계를 가로지르는 세로 효과음도 전부 포함할 수 있도록 탐색창을 겹친다.
  const area = expandedBox(image, cell, Math.round(Math.min(cell.width, cell.height) * .36));
  const w = Math.min(area.width, Math.ceil(cell.width * .62));
  const h = Math.min(area.height, Math.ceil(cell.height * 1.03));
  const options: Box[] = [];
  for (const ry of [0, .5, 1]) for (const rx of [0, .18, .5, .82, 1]) {
    const box = outlinedBox(image, { x: area.x + Math.round(rx * (area.width - w)),
      y: area.y + Math.round(ry * (area.height - h)), width: w, height: h }, source);
    if (box && box.x < cell.x + cell.width && box.y < cell.y + cell.height &&
        box.x + box.width > cell.x && box.y + box.height > cell.y) options.push(box);
  }
  // 창마다 서로 다른 글자 부분이 보이면, 다른 후보를 모두 포함하는 완전한 묶음만 사용한다.
  // 좁은 창 하나에서만 보이거나 서로 떨어진 두 후보가 둘 다 반복되면 검수로 남긴다.
  return options.filter(box => options.filter(other =>
    Math.abs(box.x - other.x) <= 4 && Math.abs(box.y - other.y) <= 4 &&
    Math.abs(box.width - other.width) <= 8 && Math.abs(box.height - other.height) <= 8).length >= 2);
}

export function verifySceneLettering(image: Image, region: Guess & Pick<WebtoonRegion, 'kind'>, cell?: Box): Box | null {
  const flat = flatLettering(image, region);
  if (flat) return flat;
  if (region.kind === 'sfx') {
    const pad = Math.ceil(Math.max(12, Math.min(image.width * .12, Math.max(region.box.width, region.box.height) * .45)));
    const shaped = outlinedBox(image, expandedBox(image, region.box, pad), region.source);
    if (shaped) return shaped;
    if (cell) {
      // 같은 줄의 칸 번호가 뒤바뀔 수 있다. 인접 칸에서도 반복된 외곽선을 찾되,
      // 서로 다른 두 문구를 가리키면 어느 쪽도 원본에 덮어쓰지 않는다.
      const stride = Math.round(cell.width * .7);
      const columns = new Set([cell.x, Math.max(0, cell.x - stride), Math.min(image.width - cell.width, cell.x + stride)]);
      const options = [...columns].flatMap(x => repeatedOutlines(image, { ...cell, x }, region.source));
      if (options.length) {
        return options.find(box => options.every(other => other.x >= box.x - 4 && other.y >= box.y - 4 &&
          other.x + other.width <= box.x + box.width + 4 && other.y + other.height <= box.y + box.height + 4)) ?? null;
      }
    }
  }
  return cell ? flatLettering(image, { source: region.source, box: cell }, true) : null;
}
