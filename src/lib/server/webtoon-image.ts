import sharp from 'sharp';
import { TranslationError } from './translation-input';

const maxPixels = 48_000_000;
const tileHeight = 1800;
const overlap = 256;

export async function decodeWebtoon(bytes: Buffer) {
  const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (!png && !jpeg) throw new TranslationError(415, 'PNG 또는 JPEG 이미지를 선택해 주세요.');
  try {
    const input = sharp(bytes, { limitInputPixels: maxPixels, failOn: 'warning' });
    const metadata = await input.metadata();
    if (!['png', 'jpeg'].includes(metadata.format) || (metadata.pages ?? 1) > 1) {
      throw new TranslationError(415, '정지된 PNG 또는 JPEG 이미지를 선택해 주세요.');
    }
    const { width, height } = metadata.autoOrient;
    if (width > 4096 || height > 32768 || width * height > maxPixels) {
      throw new TranslationError(413, '가로 4,096px, 세로 32,768px, 4,800만 화소 이하 이미지를 선택해 주세요.');
    }
    // 브라우저의 JPEG 방향을 맞추고 원본을 한 번만 디코딩한다.
    const pixels = await input.autoOrient().flatten({ background: '#ffffff' })
      .toColourspace('srgb').removeAlpha().raw().toBuffer();
    return {
      width, height, pixels,
      async *tiles() {
        for (let top = 0; top < height; top += tileHeight - overlap) {
          const size = Math.min(height - top, tileHeight);
          const image = await sharp(pixels, { raw: { width, height, channels: 3 } })
            .extract({ left: 0, top, width, height: size })
            .resize({ width: 1800, height: tileHeight, fit: 'inside', withoutEnlargement: true })
            .png().toBuffer();
          yield { top, height: size, image };
          if (top + size === height) break;
        }
      },
    };
  } catch (error) {
    if (error instanceof TranslationError) throw error;
    if (error instanceof Error && /pixel limit/i.test(error.message)) {
      throw new TranslationError(413, '이미지는 4,800만 화소 이하로 올려 주세요.');
    }
    throw new TranslationError(415, 'PNG 또는 JPEG 이미지를 읽을 수 없어요.');
  }
}
