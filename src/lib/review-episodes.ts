import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { reviewEpisodes } from './episode';

export async function getReviewEpisode(number: number) {
  const episode = reviewEpisodes.find(item => item.number === number);
  if (!episode) return;

  // 원고가 교체되면 이전 원고의 검수 결과와 분리한다.
  const parts = await Promise.all(episode.parts.map(async part => {
    let url = part.url;
    let bytes: Buffer;
    try {
      bytes = await readFile(join(process.cwd(), 'public', url));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EACCES' && code !== 'EPERM') throw error;
      // 원본 파일의 Windows 접근 권한이 다른 경우 동일한 원고의 배포용 사본을 연다.
      url = '/review-art/' + part.file;
      bytes = await readFile(join(process.cwd(), 'public', url));
    }
    // 회차 화면이 원본을 불러오기 전에도 구간 높이를 잡아 두어야 구간 이동 위치가 어긋나지 않는다.
    const { width, height } = await sharp(bytes).metadata();
    return { ...part, url, width, height, hash: createHash('sha256').update(bytes).digest('hex') };
  }));
  return { ...episode, parts };
}
