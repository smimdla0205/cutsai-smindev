import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { reviewEpisodes } from './episode';

export async function getReviewEpisode(number: number) {
  const episode = reviewEpisodes.find(item => item.number === number);
  if (!episode) return;
  const publicDir = join(process.cwd(), 'public');

  // 원고가 교체되면 이전 원고의 검수 결과와 분리한다.
  const parts = await Promise.all(episode.parts.map(async part => {
    let url = part.url;
    let bytes: Buffer;
    try {
      bytes = await readFile(join(publicDir, url));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'EACCES' && code !== 'EPERM') throw error;
      // 원본이 없거나 접근할 수 없으면 같은 구간의 배포용 사본을 연다.
      url = '/review-art/' + part.file;
      try { bytes = await readFile(join(publicDir, url)); }
      catch (copyError) {
        if ((copyError as NodeJS.ErrnoException).code !== 'ENOENT') throw copyError;
        if (code === 'ENOENT') return;
        throw error;
      }
    }
    // 회차 화면이 원본을 불러오기 전에도 구간 높이를 잡아 두어야 구간 이동 위치가 어긋나지 않는다.
    const { width, height } = await sharp(bytes).metadata();
    return { ...part, url, width, height, hash: createHash('sha256').update(bytes).digest('hex') };
  }));
  if (parts.every(part => part !== undefined)) return { ...episode, parts };
}
