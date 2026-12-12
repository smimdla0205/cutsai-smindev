import { notFound } from 'next/navigation';
import { reviewEpisodes } from '@/lib/episode';
import { getReviewEpisode } from '@/lib/review-episodes';
import { EpisodeReview } from './episode-review';

export default async function EpisodePage({ params }: { params: Promise<{ episode: string }> }) {
  const { episode } = await params;
  if (!/^[1-9]\d*$/.test(episode)) notFound();
  const entry = await getReviewEpisode(Number(episode));
  if (!entry) notFound();
  return <EpisodeReview key={entry.number} episode={entry} numbers={reviewEpisodes.map(item => item.number)} />;
}
