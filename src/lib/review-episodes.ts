import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { episodeParts } from './episode';

export const reviewEpisodes = [1, 2, 3, 4, 5].map(number => ({
  number,
  parts: episodeParts(number),
}));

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
    return { ...part, url, hash: createHash('sha256').update(bytes).digest('hex') };
  }));
  return { ...episode, parts };
}
