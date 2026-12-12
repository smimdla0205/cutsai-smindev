import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { reviewEpisodes } from './episode';

type ImageMetadata = { width: number | undefined; height: number | undefined; hash: string };
const metadataCache = new Map<string, { version: string; value: Promise<ImageMetadata> }>();

async function readImageMetadata(path: string) {
  const { size, mtimeMs, ctimeMs } = await stat(path);
  const version = `${size}:${mtimeMs}:${ctimeMs}`;
  const cached = metadataCache.get(path);
  if (cached?.version === version) return cached.value;

  const entry = {
    version,
    value: (async () => {
      const bytes = await readFile(path);
      const { width, height } = await sharp(bytes).metadata();
      return { width, height, hash: createHash('sha256').update(bytes).digest('hex') };
    })(),
  };
  // 등록된 원고와 사본의 메타데이터만 보관하고, 동시 요청도 같은 작업을 기다린다.
  metadataCache.set(path, entry);
  try {
    return await entry.value;
  } catch (error) {
    if (metadataCache.get(path) === entry) metadataCache.delete(path);
    throw error;
  }
}

export async function getReviewEpisode(number: number) {
  const episode = reviewEpisodes.find(item => item.number === number);
  if (!episode) return;
  const publicDir = join(process.cwd(), 'public');

  const parts = await Promise.all(episode.parts.map(async part => {
    let url = part.url;
    let metadata: ImageMetadata;
    try {
      metadata = await readImageMetadata(join(publicDir, url));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'EACCES' && code !== 'EPERM') throw error;
      // 원본이 없거나 접근할 수 없으면 같은 구간의 배포용 사본을 연다.
      url = '/review-art/' + part.file;
      try { metadata = await readImageMetadata(join(publicDir, url)); }
      catch (copyError) {
        if ((copyError as NodeJS.ErrnoException).code !== 'ENOENT') throw copyError;
        if (code === 'ENOENT') return;
        throw error;
      }
    }
    return { ...part, ...metadata, url: `${url}?v=${metadata.hash}` };
  }));
  if (parts.every(part => part !== undefined)) return { ...episode, parts };
}
