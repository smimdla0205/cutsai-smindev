import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getReviewEpisode } from '@/lib/review-episodes';
import type { EpisodeTranslation } from '@/lib/episode-translations';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ episode: string }> }) {
  const { episode } = await params;
  const entry = /^[1-9]\d*$/.test(episode) && await getReviewEpisode(Number(episode));
  const headers = { 'Cache-Control': 'no-store' };
  if (!entry) return Response.json({ error: '회차를 찾을 수 없어요.' }, { status: 404, headers });
  try {
    const translations: Record<number, EpisodeTranslation> = {};
    await Promise.all(entry.parts.map(async part => {
      const file = join(process.cwd(), 'data', 'episode-translations', 'en', part.file.replace(/\.jpg$/, '.json'));
      let raw;
      try { raw = await readFile(file); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
        throw error;
      }
      const { sourceHash, result } = JSON.parse(raw.toString('utf8')) as EpisodeTranslation;
      if (sourceHash !== part.hash) return;
      if (!result || !Number.isInteger(result.width) || !Number.isInteger(result.height) || !Array.isArray(result.regions)) {
        throw new Error('검수본 형식이 올바르지 않아요.');
      }
      translations[part.number] = { sourceHash, revision: createHash('sha256').update(raw).digest('hex'), result };
    }));
    return Response.json(translations, { headers });
  } catch {
    return Response.json({ error: '회차 검수본을 불러올 수 없어요.' }, { status: 500, headers });
  }
}
