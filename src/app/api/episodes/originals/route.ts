import { reviewEpisodes } from '@/lib/episode';
import { getReviewEpisode } from '@/lib/review-episodes';

export const dynamic = 'force-static';

export async function GET() {
  const originals = await Promise.all(reviewEpisodes.map(async ({ number }) => {
    const entry = await getReviewEpisode(number);
    return entry?.parts.map(part => [part.hash, { episode: number, part: part.number }]) ?? [];
  }));
  return Response.json(Object.fromEntries(originals.flat()));
}
