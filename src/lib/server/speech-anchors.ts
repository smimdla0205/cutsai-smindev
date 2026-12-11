import sharp from 'sharp';
import type { WebtoonRegion } from '../webtoon';

type Box = WebtoonRegion['box'];
type Pixels = { width: number; height: number; pixels: Buffer };

// 밝은 폐곡선 안에서 글자 획을 찾는다. 검출된 사각형은 모델이 같은 문구를 식별한 뒤에만 사용한다.
export function speechAnchors(image: Pixels, top: number, height: number): Box[] {
  const step = Math.max(1, Math.ceil(image.width / 900));
  const w = Math.ceil(image.width / step), h = Math.ceil(height / step);
  const white = new Uint8Array(w * h);
  const dark = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let p = (top + y * step) * image.width * 3;
    for (let x = 0; x < w; x++, p += 3 * step) {
      const r = image.pixels[p], g = image.pixels[p + 1], b = image.pixels[p + 2];
      white[y * w + x] = Number(Math.min(r, g, b) >= 230);
      dark[y * w + x] = Number(Math.max(r, g, b) < 150);
    }
  }
  const queue = new Int32Array(w * h);
  const found: Box[] = [];
  for (let seed = 0; seed < white.length; seed++) {
    if (!white[seed]) continue;
    let count = 1, left = w, right = -1, first = h, last = -1;
    queue[0] = seed;
    white[seed] = 0;
    function visit(index: number) {
      if (white[index]) { white[index] = 0; queue[count++] = index; }
    }
    for (let i = 0; i < count; i++) {
      const pos = queue[i], x = pos % w, y = Math.floor(pos / w);
      left = Math.min(left, x); right = Math.max(right, x);
      first = Math.min(first, y); last = Math.max(last, y);
      if (x) visit(pos - 1);
      if (x + 1 < w) visit(pos + 1);
      if (y) visit(pos - w);
      if (y + 1 < h) visit(pos + w);
    }
    const width = right - left + 1, tall = last - first + 1;
    if (count < 400 || count < width * tall * .42 || width < 24 || tall < 22 ||
        width > w * .9 || tall > w * .9 || first === 0 || last === h - 1) continue;
    // 흰 면의 바깥에서 닿을 수 있는 획은 꼬리·테두리·그림이므로 지울 범위에서 제외한다.
    const stride = width + 2, patch = new Uint8Array(stride * (tall + 2));
    for (let i = 0; i < count; i++) {
      const pos = queue[i], x = pos % w, row = Math.floor(pos / w) - first;
      patch[(row + 1) * stride + x - left + 1] = 1;
    }
    let outside = 1;
    const borderQueue = new Int32Array(patch.length);
    patch[0] = 2;
    function expand(index: number) {
      if (patch[index] === 0) { patch[index] = 2; borderQueue[outside++] = index; }
    }
    for (let i = 0; i < outside; i++) {
      const pos = borderQueue[i], col = pos % stride;
      if (col > 0) expand(pos - 1);
      if (col + 1 < stride) expand(pos + 1);
      if (pos >= stride) expand(pos - stride);
      if (pos + stride < patch.length) expand(pos + stride);
    }
    let x0 = w, x1 = -1, y0 = h, y1 = -1, ink = 0;
    for (let row = 0; row < tall; row++) {
      const y = first + row;
      for (let x = left; x <= right; x++) if (!patch[(row + 1) * stride + x - left + 1] && dark[y * w + x]) {
        x0 = Math.min(x0, x); x1 = Math.max(x1, x);
        y0 = Math.min(y0, y); y1 = Math.max(y1, y); ink++;
      }
    }
    const inkW = x1 - x0 + 1, inkH = y1 - y0 + 1;
    if (ink < 18 || inkW < 6 || inkH < 6 || ink < inkW * inkH * .07 ||
        ink > inkW * inkH * .83 || inkW > width * .91 || inkH > tall * .86) continue;
    const pad = 3 * step;
    const x = Math.max(0, x0 * step - pad), y = Math.max(0, y0 * step - pad);
    found.push({ x, y, width: Math.min(image.width, (x1 + 1) * step + pad) - x,
      height: Math.min(height, (y1 + 1) * step + pad) - y });
  }
  // 후보가 너무 많으면 작은 그림 조각보다 식별 가능한 크기의 문구를 우선한다.
  return found.sort((a, b) => b.width * b.height - a.width * a.height).slice(0, 16)
    .sort((a, b) => a.y - b.y || a.x - b.x);
}

export async function anchorSheet(image: Pixels, top: number, boxes: Box[], options?: { cellHeight: number; cellWidth?: number; unnumberedSingle: boolean }) {
  if (!boxes.length) return;
  // 원본의 작은 채팅 글씨가 축소돼 받침·구두점이 합쳐지지 않도록 칸 크기를 잡는다.
  const cellWidth = options?.cellWidth ?? 344, cellHeight = options?.cellHeight ?? 152, numberWidth = 36;
  const columns = Math.min(3, boxes.length);
  const width = columns * cellWidth, height = Math.ceil(boxes.length / columns) * cellHeight;
  const crops = await Promise.all(boxes.map(async (box, i) => {
    const crop = Buffer.allocUnsafe(box.width * box.height * 3);
    for (let row = 0; row < box.height; row++) {
      const start = ((top + box.y + row) * image.width + box.x) * 3;
      image.pixels.copy(crop, row * box.width * 3, start, start + box.width * 3);
    }
    const raw = sharp(crop, { raw: { width: box.width, height: box.height, channels: 3 } });
    const single = options?.unnumberedSingle && boxes.length === 1;
    const input = await (single ? raw.resize(640, 640, { fit:'inside' }) :
      raw.resize(cellWidth - numberWidth - 4, cellHeight - 6, { fit: 'contain', background: '#ffffff' })).png().toBuffer();
    return { input, left: i % columns * cellWidth + numberWidth, top: Math.floor(i / columns) * cellHeight + 3 };
  }));
  if (options?.unnumberedSingle && boxes.length === 1) return crops[0].input;
  const labels = boxes.map((_, i) =>
    '<text x="' + (i % columns * cellWidth + 4) + '" y="' + (Math.floor(i / columns) * cellHeight + 50) +
    '" font-size="21" font-family="sans-serif" fill="black">' + (i + 1) + '</text>').join('');
  const background = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="' + width +
    '" height="' + height + '"><rect width="100%" height="100%" fill="#e9edf1"/>' + labels + '</svg>');
  return sharp(background).composite(crops).png().toBuffer();
}
