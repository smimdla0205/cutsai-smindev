import sharp from 'sharp';
import type { WebtoonRegion } from '../webtoon';

type Box = WebtoonRegion['box'];
export type SceneLocator = { sheet: Buffer; cells: Box[]; width: number; height: number };

// 모든 장면을 겹치는 칸으로 나눈다. 글씨 색이나 말풍선 검출 여부는 칸 선정에 관여하지 않는다.
export async function sceneLocator(image: Buffer): Promise<SceneLocator | undefined> {
  const { width, height } = await sharp(image).metadata();
  const cols = Math.min(4, Math.ceil(width / 440)), rows = Math.min(6, Math.ceil(height / 330));
  if (cols * rows === 1) return;
  const w = Math.ceil(width / (1 + .7 * (cols - 1))), h = Math.ceil(height / (1 + .7 * (rows - 1)));
  const scale = Math.min(1, 300 / w, 280 / h);
  const sw = Math.max(1, Math.round(w * scale)), sh = Math.max(1, Math.round(h * scale));
  const cells: Box[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x = Math.round(col * (width - w) / Math.max(1, cols - 1));
      const y = Math.round(row * (height - h) / Math.max(1, rows - 1));
      cells.push({ x, y, width: w, height: h });
    }
  }
  const header = 26, gutter = 4;
  const atlasWidth = cols * (sw + gutter), atlasHeight = rows * (sh + header + gutter);
  const raw = await sharp(image).removeAlpha().toColourspace('srgb').raw().toBuffer();
  const labels: string[] = [];
  const crops = await Promise.all(cells.map(async (box, i) => {
    const left = i % cols * (sw + gutter), top = Math.floor(i / cols) * (sh + header + gutter);
    labels.push('<text x="' + (left + 5) + '" y="' + (top + 20) + '">#' + (i + 1) + '</text>');
    const bytes = Buffer.allocUnsafe(w * h * 3);
    for (let row = 0; row < h; row++) {
      const start = ((box.y + row) * width + box.x) * 3;
      raw.copy(bytes, row * w * 3, start, start + w * 3);
    }
    const input = await sharp(bytes, { raw: { width: w, height: h, channels: 3 } }).resize(sw, sh, { fit: 'fill' }).png().toBuffer();
    return { input, left, top: top + header };
  }));
  const background = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="' + atlasWidth +
    '" height="' + atlasHeight + '"><rect width="100%" height="100%" fill="#253147"/><g fill="white" font-family="sans-serif" font-size="19">' +
    labels.join('') + '</g></svg>');
  return { sheet: await sharp(background).composite(crops).png().toBuffer(), cells, width, height };
}
