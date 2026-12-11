import type { WebtoonRegion } from '../webtoon';
import { overlapFraction, spelling, type ReadCrop } from './ink-proof';

// 두 판독에서 한국어가 보였지만 문구를 결정하지 못한 위치를 검수 목록에 남긴다.
export function unresolvedCrops(crops: ReadCrop[], regions: Pick<WebtoonRegion, 'box' | 'source'>[]): ReadCrop[] {
  const pending: ReadCrop[] = [];
  for (const crop of crops) {
    if (!crop.detailSource || !/[가-힣]/u.test(crop.source) || !/[가-힣]/u.test(crop.detailSource)) continue;
    const word = spelling(crop.source);
    const detail = spelling(crop.detailSource);
    if (word !== detail && !Array.from(word).some((_, i) => {
      const pair = word.slice(i, i + 2);
      return /^[가-힣]{2}$/u.test(pair) && detail.includes(pair);
    })) continue;
    const covered = regions.some(region => {
      if (overlapFraction(region.box, crop.box) < .55) return false;
      const size = region.box.width * region.box.height, cropSize = crop.box.width * crop.box.height;
      return Math.min(size, cropSize) >= .45 * Math.max(size, cropSize) || spelling(region.source).includes(word);
    });
    if (!covered && !pending.some(other => overlapFraction(other.box, crop.box) >= .65)) pending.push(crop);
  }
  return pending;
}
